begin;
set local lock_timeout = '3s';

create function public.anya_live_resume()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'size', a.size, 'revision', c.revision)
  from public.anya_work_resume r
  join public.anya_work_assets a on a.id = r.asset_id and a.kind = 'pdf'
  join public.anya_portfolio_content c on c.id
  where r.id;
$$;
revoke all on function public.anya_live_resume() from public;
grant execute on function public.anya_live_resume() to anon, authenticated;

alter table public.anya_work_assets
  add column width integer,
  add column height integer,
  add constraint anya_work_asset_dimensions check (
    (width is null and height is null)
    or (kind = 'image' and width is not null and height is not null
      and width between 1 and 1024 and height between 1 and 1024)
  );

create function private.anya_work_image_dimensions(p_blocks jsonb)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(
    (b - 'dimensions') || case when a.width is not null then
      jsonb_build_object('dimensions', jsonb_build_object('width', a.width, 'height', a.height))
    else '{}'::jsonb end order by position), '[]'::jsonb)
  from jsonb_array_elements(p_blocks) with ordinality blocks(b, position)
  left join public.anya_work_assets a
    on a.kind = 'image' and a.id = case when b->>'type' = 'image' then (b->>'assetId')::uuid end;
$$;
revoke all on function private.anya_work_image_dimensions(jsonb) from public, anon, authenticated, service_role;

create function private.anya_work_set_image_dimensions()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.blocks := private.anya_work_image_dimensions(new.blocks);
  return new;
end;
$$;
revoke all on function private.anya_work_set_image_dimensions() from public, anon, authenticated, service_role;

-- The existing placement guard locks assets before dimensions are copied.
create trigger anya_set_image_dimensions before insert or update of blocks on public.anya_work_posts
  for each row execute function private.anya_work_set_image_dimensions();

create or replace function private.anya_work_history_blocks(p_blocks jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(
    case
      when b->>'type' in ('paragraph', 'heading') then jsonb_build_object('type', b->'type', 'text', b->'text')
        || case when b ? 'links' then jsonb_build_object('links', (
          select coalesce(jsonb_agg(jsonb_build_object('start', l->'start', 'end', l->'end', 'href', l->'href')
            order by link_position), '[]'::jsonb)
          from jsonb_array_elements(b->'links') with ordinality links(l, link_position)
        )) else '{}'::jsonb end
      when b->>'type' = 'image' then jsonb_build_object('type', 'image', 'assetId', b->'assetId', 'alt', b->'alt')
        || case when b->'decorative' = 'true'::jsonb then '{"decorative":true}'::jsonb else '{}'::jsonb end
        || case when b ? 'caption' then jsonb_build_object('caption', b->'caption') else '{}'::jsonb end
        || case when b ? 'dimensions' then jsonb_build_object('dimensions', b->'dimensions') else '{}'::jsonb end
      when b->>'type' = 'video' then jsonb_build_object('type', 'video', 'videoId', b->'videoId')
        || case when b ? 'caption' then jsonb_build_object('caption', b->'caption') else '{}'::jsonb end
        || case when b ? 'transcript' then jsonb_build_object('transcript', b->'transcript') else '{}'::jsonb end
        || case when b ? 'track' then jsonb_build_object('track', jsonb_build_object(
          'kind', b#>'{track,kind}', 'language', b#>'{track,language}', 'vtt', b#>'{track,vtt}')) else '{}'::jsonb end
    end order by block_position), '[]'::jsonb)
  from jsonb_array_elements(p_blocks) with ordinality blocks(b, block_position);
$$;

create or replace function public.anya_work_finish_publication(p_id uuid, p_blocks jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.anya_work_posts; o public.anya_work_publications; old_operation uuid;
begin
  select * into o from public.anya_work_publications where id = p_id;
  if not found then raise exception 'Operation not found' using errcode = 'P0002'; end if;
  select * into p from public.anya_work_posts where id = o.post_id for update;
  select * into o from public.anya_work_publications where id = p_id for update;
  if o.state <> 'preparing' or o.lease_until <= now() or p.revision <> o.revision then
    raise exception 'Revision conflict' using errcode = '40001';
  end if;
  select operation_id into old_operation from public.anya_work_published_posts where post_id = p.id;
  if o.action = 'publish' then
    -- Dimensions describe registered assets. Older publishers need not echo them.
    if not public.anya_work_blocks_valid(p_blocks)
      or (select coalesce(jsonb_agg(b - 'url' - 'playbackUrl' - 'posterUrl' - 'dimensions' order by position), '[]'::jsonb)
          from jsonb_array_elements(p_blocks) with ordinality blocks(b, position))
        is distinct from (select coalesce(jsonb_agg(b - 'dimensions' order by position), '[]'::jsonb)
          from jsonb_array_elements(o.blocks) with ordinality blocks(b, position))
      or exists (
        select 1 from public.anya_work_video_refs where operation_id = o.id and (not desired or not synced)
      ) then raise exception 'Media not ready' using errcode = '22023'; end if;
    insert into public.anya_work_published_posts(slug, post_id, operation_id, title, category_id, blocks, project_details)
      values (p.slug, p.id, o.id, o.title, o.category_id, private.anya_work_image_dimensions(p_blocks), o.project_details)
      on conflict (slug) do update set operation_id = excluded.operation_id, title = excluded.title,
        category_id = excluded.category_id, blocks = excluded.blocks, project_details = excluded.project_details,
        published_at = now();
  else
    delete from public.anya_work_published_posts where post_id = p.id;
  end if;
  if old_operation is not null then
    update public.anya_work_video_refs set desired = false, synced = false where operation_id = old_operation;
  end if;
  update public.anya_work_publications set state = 'committed' where id = o.id;
  update public.anya_work_posts set revision = revision + 1,
    published_revision = case when o.action = 'publish' then revision + 1 else null end,
    updated_at = now() where id = p.id returning * into p;
  return to_jsonb(p);
end;
$$;

commit;
