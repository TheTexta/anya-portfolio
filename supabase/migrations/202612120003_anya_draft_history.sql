-- Local Anya-only private draft history. Apply separately with owner approval.
-- Publication snapshots and film grants remain in their existing relations.
begin;

-- Keep content and media identifiers, never delivery/preview URLs or arbitrary
-- client properties. Text links remain part of the authored content.
create function private.anya_work_history_blocks(p_blocks jsonb)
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
        || case when b ? 'caption' then jsonb_build_object('caption', b->'caption') else '{}'::jsonb end
      when b->>'type' = 'video' then jsonb_build_object('type', 'video', 'videoId', b->'videoId')
        || case when b ? 'caption' then jsonb_build_object('caption', b->'caption') else '{}'::jsonb end
    end order by block_position), '[]'::jsonb)
  from jsonb_array_elements(p_blocks) with ordinality blocks(b, block_position);
$$;
revoke all on function private.anya_work_history_blocks(jsonb) from public, anon, authenticated, service_role;

create table public.anya_work_post_history (
  post_id uuid not null references public.anya_work_posts(id),
  revision integer not null check (revision >= 0),
  title text not null check (public.anya_has_text(title) and public.anya_safe_text(title) and public.anya_text_length(title) <= 200),
  -- Historical categories must not prevent deliberate category replacement.
  -- A restore still goes through the current category FK in anya_work_save_post.
  category_id uuid not null,
  blocks jsonb not null check (public.anya_work_blocks_valid(blocks)
    and blocks = private.anya_work_history_blocks(blocks)),
  saved_at timestamptz not null,
  primary key (post_id, revision)
);
alter table public.anya_work_post_history enable row level security;
revoke all on public.anya_work_post_history from public, anon, authenticated, service_role;
grant select on public.anya_work_post_history to service_role;

create function private.anya_work_record_history()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.revision is distinct from old.revision then
    insert into public.anya_work_post_history(post_id, revision, title, category_id, blocks, saved_at)
      values (new.id, new.revision, new.title, new.category_id,
        private.anya_work_history_blocks(new.blocks), new.updated_at);
  end if;
  return new;
end;
$$;
revoke all on function private.anya_work_record_history() from public, anon, authenticated, service_role;

-- Install the writer before backfill under the same lock: no saved revision can
-- fall between the current-state seed and future trigger captures.
lock table public.anya_work_posts in share row exclusive mode;
create trigger anya_work_record_history after insert or update on public.anya_work_posts
  for each row execute function private.anya_work_record_history();
insert into public.anya_work_post_history(post_id, revision, title, category_id, blocks, saved_at)
  select id, revision, title, category_id, private.anya_work_history_blocks(blocks), updated_at
  from public.anya_work_posts;

-- The composite primary key supports this exclusive, newest-first keyset.
-- Fetch one extra row to distinguish a full final page from a continuation.
create function public.anya_work_list_history(p_id uuid, p_before integer default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_before is not null and (p_before < 0 or p_before > 2000000000) then
    raise exception 'Invalid history cursor' using errcode = '22023';
  end if;
  if not exists (select 1 from public.anya_work_posts where id = p_id) then
    raise exception 'Post not found' using errcode = 'P0002';
  end if;
  return (
    with candidates as materialized (
      select revision, title, saved_at from public.anya_work_post_history
      where post_id = p_id and revision < coalesce(p_before::bigint, 2147483648)
      order by revision desc limit 21
    ), page as (
      select * from candidates order by revision desc limit 20
    )
    select jsonb_build_object(
      'versions', (select coalesce(jsonb_agg(jsonb_build_object(
        'revision', revision, 'title', title, 'savedAt', saved_at
      ) order by revision desc), '[]'::jsonb) from page),
      'nextBefore', case when (select count(*) from candidates) > 20
        then (select min(revision) from page) else null end
    )
  );
end;
$$;
revoke all on function public.anya_work_list_history(uuid, integer) from public, anon, authenticated;
grant execute on function public.anya_work_list_history(uuid, integer) to service_role;

commit;
