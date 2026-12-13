-- Apply after the post/history migrations. Only the editor's server can
-- reserve an unused upload. Provider I/O happens after the transaction.
begin;
set local lock_timeout = '3s';

create table private.anya_media_removals (
  kind text not null check (kind in ('image','pdf','video','homepage')),
  media_id text not null,
  uploaded_at timestamptz not null,
  inventory jsonb,
  requested_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (kind, media_id)
);
alter table private.anya_media_removals enable row level security;
revoke all on private.anya_media_removals from public, anon, authenticated, service_role;

-- Retired grants still need a permanent film identity even after the upload
-- leaves the library. Never recycle IDs on delayed upload acknowledgements.
create table private.anya_film_ids (id text primary key);
alter table private.anya_film_ids enable row level security;
revoke all on private.anya_film_ids from public, anon, authenticated, service_role;
lock table public.anya_work_videos in share row exclusive mode;
insert into private.anya_film_ids select id from public.anya_work_videos;
alter table public.anya_work_video_refs
  drop constraint anya_work_video_refs_video_id_fkey,
  add foreign key (video_id) references private.anya_film_ids(id);

create function private.anya_register_media() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'anya_work_videos' then
    insert into private.anya_film_ids values (new.id);
  elsif exists (select 1 from private.anya_media_removals
      where media_id = new.id::text and kind in ('image','pdf','homepage')) then
    raise exception 'Retired media ID' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke all on function private.anya_register_media() from public, anon, authenticated, service_role;
create trigger anya_register_film after insert on public.anya_work_videos
  for each row execute function private.anya_register_media();
create trigger anya_register_asset after insert on public.anya_work_assets
  for each row execute function private.anya_register_media();
create trigger anya_register_homepage after insert on public.anya_portfolio_assets
  for each row execute function private.anya_register_media();

-- JSON placements need the equivalent of a foreign-key lock. A concurrent
-- removal waits for the save (including its history trigger), or wins and
-- causes the save/restore to fail. Resume already has an actual foreign key.
create function private.anya_lock_media() returns trigger
language plpgsql security definer set search_path = '' as $$
declare item record;
begin
  for item in select distinct b->>'type' as kind,
    case when b->>'type' = 'image' then b->>'assetId' else b->>'videoId' end as media_id
    from jsonb_array_elements(new.blocks) b where b->>'type' in ('image','video') order by 1,2
  loop
    if item.kind = 'image' then
      perform 1 from public.anya_work_assets where id = item.media_id::uuid and kind = 'image' for key share;
    else
      perform 1 from public.anya_work_videos where id = item.media_id for key share;
    end if;
    if not found then raise exception 'Unknown asset' using errcode = '22023'; end if;
  end loop;
  return new;
end;
$$;
revoke all on function private.anya_lock_media() from public, anon, authenticated, service_role;
create trigger anya_lock_media before insert or update of blocks on public.anya_work_posts
  for each row execute function private.anya_lock_media();

-- Pasted links can target an upload without an image/video block. Extract
-- canonical upload UUIDs from authored hrefs only, including escaped URLs.
create function private.anya_link_targets(content jsonb) returns setof text
language plpgsql immutable strict set search_path = '' as $$
declare href text; code text;
begin
  for href in select distinct lower(value #>> '{}') from jsonb_path_query(content, '$.**.href') as links(value)
  loop
    if strpos(href, '%') > 0 then
      href := regexp_replace(href, '%(25)+([0-9a-f]{2})', '%\2', 'g');
      for code in select distinct m[1] from regexp_matches(href, '%(2d|3[0-9]|[46][1-6])', 'g') m loop
        href := replace(href, '%' || code, lower(chr(get_byte(decode(code, 'hex'), 0))));
      end loop;
    end if;
    return query select m[1] from regexp_matches(href, '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}', 'g') m;
  end loop;
end;
$$;
revoke all on function private.anya_link_targets(jsonb) from public, anon, authenticated, service_role;
create function private.anya_guard_link_targets() returns trigger
language plpgsql security definer set search_path = '' as $$
declare target text;
begin
  for target in select distinct t from private.anya_link_targets(to_jsonb(new)->tg_argv[0]) t order by t loop
    perform pg_advisory_xact_lock_shared(hashtextextended('anya:upload:' || target, 0));
    if exists (select 1 from private.anya_media_removals where media_id = target) then
      raise exception 'Unknown asset' using errcode = '22023';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function private.anya_guard_link_targets() from public, anon, authenticated, service_role;
create trigger anya_guard_link_targets before insert or update of blocks on public.anya_work_posts
  for each row execute function private.anya_guard_link_targets('blocks');
create trigger anya_guard_link_targets before insert or update of document on public.anya_portfolio_content
  for each row execute function private.anya_guard_link_targets('document');

-- Protect promotion before the first public PUT, including ambiguous failures.
alter table public.anya_portfolio_assets
  add column promotion_started boolean not null default false,
  add column finalizing_at timestamptz;

create view private.anya_uploads as
with linked as (
  select distinct target from (
    select document from public.anya_portfolio_content
    union all select blocks from public.anya_work_posts
    union all select blocks from public.anya_work_post_history
    union all select blocks from public.anya_work_publications
    union all select blocks from public.anya_work_published_posts
  ) documents cross join lateral private.anya_link_targets(document) as target
), uses as (
  select kind, media_id, count(*) as placements,
    (array_agg(coalesce(nullif(alt,''), nullif(caption,''), title) order by revision desc))[1] as label,
    (array_agg(jsonb_build_object('title', title, 'postId', post_id, 'visibility', visibility,
      'revision', revision) order by revision desc, post_id))[1:6] as locations
  from public.anya_work_media_placements group by kind, media_id
), uploads as (
  select a.kind, a.id::text as media_id, a.created_at, a.size, a.sha256, null::text as dimensions,
    case when exists (select 1 from public.anya_work_resume where asset_id = a.id)
      then 'Current résumé' end as protected
  from public.anya_work_assets a
  union all
  select 'video', v.id, v.created_at, null, null, null,
    case when exists (select 1 from public.anya_work_video_refs r
      where r.video_id = v.id and (r.desired or not r.synced or r.retirement_claim is not null))
      then 'Public video link or retirement in progress' end
  from public.anya_work_videos v
  union all
  select 'homepage', a.id::text, a.created_at, null, a.sha256, a.width || ' × ' || a.height,
    case when exists (select 1 from public.anya_portfolio_content where
        document->'contactStills' ? a.id::text) then 'Homepage contact stills'
      when exists (select 1 from public.anya_portfolio_content where
        document->'links' @> jsonb_build_array(jsonb_build_object('image', jsonb_build_object('id', a.id))))
        then 'Homepage biography'
      when a.status = 'published' or a.promotion_started then 'Public image address reserved'
      when a.status <> 'ready' or a.finalizing_at is not null or a.created_at > now() - interval '5 minutes'
        then 'Upload incomplete or still within its upload window' end
  from public.anya_portfolio_assets a
)
select u.kind, u.media_id, u.created_at, u.size, u.sha256, u.dimensions, uses.label,
  coalesce(uses.placements, 0) as placements, uses.locations,
  coalesce(u.protected, case when uses.placements > 0 then 'Used by posts or saved revisions'
    when linked.target is not null then 'Used by a saved link' end) as protected,
  false as pending
from uploads u left join uses using(kind, media_id) left join linked on linked.target = u.media_id
union all
select kind, media_id, uploaded_at, null, null, null, null, 0, null, null, true
from private.anya_media_removals where finished_at is null;
revoke all on private.anya_uploads from public, anon, authenticated, service_role;

create function public.anya_inspect_uploads(p_kind text, p_offset integer, p_id text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', media_id, 'kind', kind, 'createdAt', created_at, 'size', size, 'dimensions', dimensions,
    'label', label, 'placements', placements, 'locations', coalesce(locations, '{}'),
    'blocked', protected, 'pending', pending
  ) order by created_at desc, kind, media_id), '[]'::jsonb) from (
    select * from private.anya_uploads where (p_kind = 'all' or kind = p_kind)
      and (p_id is null or media_id = p_id)
    order by created_at desc, kind, media_id limit 13 offset p_offset
  ) page;
$$;

create function public.anya_reserve_removal(p_kind text, p_id text, p_uploaded_at timestamptz, p_inventory jsonb)
returns jsonb language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $$
declare item private.anya_uploads; reserved jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('anya:upload:' || p_id, 0));
  if p_kind = 'video' then
    perform 1 from public.anya_work_videos where id = p_id for update;
  elsif p_kind = 'homepage' then
    perform 1 from public.anya_portfolio_assets where id = p_id::uuid for update;
  elsif p_kind in ('image','pdf') then
    perform 1 from public.anya_work_assets where id = p_id::uuid and kind = p_kind for update;
  else raise exception 'Invalid type' using errcode = '22023';
  end if;
  -- New snapshot after acquiring the lock, never a cached usage count.
  select * into strict item from private.anya_uploads where kind = p_kind and media_id = p_id;
  if item.protected is not null or item.created_at is distinct from p_uploaded_at then
    raise exception 'Media in use or changed' using errcode = 'PT409';
  end if;
  if item.pending then
    select inventory into strict reserved from private.anya_media_removals
      where kind = p_kind and media_id = p_id and finished_at is null;
  else
    if nullif(p_inventory->>'scope', '') is null
       or jsonb_array_length(p_inventory->'files') is distinct from
         (case when p_kind = 'video' then 0 when p_kind = 'pdf' then 1 else 2 end)
       or (p_kind <> 'video' and p_inventory #>> '{files,0,hash}' is distinct from item.sha256) then
      raise exception 'Inventory mismatch' using errcode = 'PT409';
    end if;
    reserved := p_inventory;
    insert into private.anya_media_removals(kind, media_id, uploaded_at, inventory)
      values (p_kind, p_id, item.created_at, reserved);
    if p_kind = 'video' then
      delete from public.anya_work_videos where id = p_id;
    elsif p_kind = 'homepage' then
      delete from public.anya_portfolio_assets where id = p_id::uuid;
    else
      delete from public.anya_work_assets where id = p_id::uuid and kind = p_kind;
    end if;
    if not found then raise exception 'Upload changed' using errcode = 'PT409'; end if;
  end if;
  return jsonb_build_object('id', p_id, 'kind', p_kind, 'inventory', reserved);
end;
$$;
create function public.anya_finish_removal(p_kind text, p_id text)
returns text language sql security definer set search_path = '' as $$
  update private.anya_media_removals set finished_at = now(), inventory = null
    where kind = p_kind and media_id = p_id and finished_at is null returning media_id;
$$;
revoke delete on public.anya_work_assets, public.anya_work_videos from service_role;
revoke all on function public.anya_inspect_uploads(text, integer, text),
  public.anya_reserve_removal(text,text,timestamptz,jsonb), public.anya_finish_removal(text,text)
  from public, anon, authenticated;
grant execute on function public.anya_inspect_uploads(text, integer, text),
  public.anya_reserve_removal(text,text,timestamptz,jsonb), public.anya_finish_removal(text,text)
  to service_role;
commit;
