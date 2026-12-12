-- Private metadata discovery only. No storage mutation, publication, or deletion.
-- Apply locally first; production deployment needs separate owner approval.
begin;

create index anya_work_assets_library_idx
  on public.anya_work_assets(created_at desc, id desc) where kind = 'image';
create index anya_work_videos_library_idx
  on public.anya_work_videos(created_at desc, id desc);

-- Requires 202612120003_anya_draft_history.sql. Keep saved-history expansion in
-- this separate, service-only view so later history storage changes have one seam.
-- Do not infer that a missing placement means an object is safe to delete.
create view public.anya_work_saved_media_placements with (security_invoker = true) as
select b->>'type' as kind,
  case when b->>'type' = 'image' then b->>'assetId' else b->>'videoId' end as media_id,
  h.post_id, h.title, p.slug, 'history'::text as visibility, h.revision,
  'saved-draft:' || h.post_id::text || ':' || h.revision::text as source_id,
  b->>'alt' as alt, b->>'caption' as caption
from public.anya_work_post_history h
join public.anya_work_posts p on p.id = h.post_id
cross join lateral jsonb_array_elements(h.blocks) b
where h.revision <> p.revision and b->>'type' in ('image', 'video');

create view public.anya_work_media_placements with (security_invoker = true) as
with documents as (
  select p.id as post_id, p.title, p.slug, p.blocks, 'draft'::text as visibility,
    p.revision, p.id::text as source_id
  from public.anya_work_posts p
  union all
  select p.post_id, p.title, p.slug, p.blocks, 'published', o.revision, o.id::text
  from public.anya_work_published_posts p
  join public.anya_work_publications o on o.id = p.operation_id
  union all
  select o.post_id, o.title, p.slug, o.blocks,
    case when o.state = 'preparing' then 'pending' else 'history' end,
    o.revision, o.id::text
  from public.anya_work_publications o
  join public.anya_work_posts p on p.id = o.post_id
  where not exists (
    select 1 from public.anya_work_published_posts live where live.operation_id = o.id
  )
)
select b->>'type' as kind,
  case when b->>'type' = 'image' then b->>'assetId' else b->>'videoId' end as media_id,
  d.post_id, d.title, d.slug, d.visibility, d.revision, d.source_id,
  b->>'alt' as alt, b->>'caption' as caption
from documents d
cross join lateral jsonb_array_elements(d.blocks) b
where b->>'type' in ('image', 'video')
union all
select kind, media_id, post_id, title, slug, visibility, revision, source_id, alt, caption
from public.anya_work_saved_media_placements;

-- Invoker rights plus explicit grants keep all private metadata service-only.
-- Existing source tables retain their RLS and grants; these views add no policy.
revoke all on public.anya_work_saved_media_placements, public.anya_work_media_placements
  from public, anon, authenticated, service_role;
grant select on public.anya_work_saved_media_placements, public.anya_work_media_placements to service_role;

create function public.anya_work_list_media(
  p_kind text, p_query text default '', p_post_id uuid default null,
  p_limit integer default 12, p_offset integer default 0
)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb; query_text text := lower(btrim(p_query));
begin
  if p_kind is null or p_kind not in ('image', 'video') or p_query is null
    or char_length(p_query) > 100 or p_query ~ '[[:cntrl:]]'
    or p_limit is null or p_limit not between 1 and 24
    or p_offset is null or p_offset not between 0 and 10000 then
    raise exception 'Invalid media library query' using errcode = '22023';
  end if;
  -- Expand retained JSON documents once per request, not for every candidate
  -- and again for both summaries on every returned row.
  with placements as materialized (
    select * from public.anya_work_media_placements where kind = p_kind
  ), media as (
    select a.id::text as id, a.kind, a.created_at
    from public.anya_work_assets a where p_kind = 'image' and a.kind = 'image'
    union all
    select v.id, 'video', v.created_at
    from public.anya_work_videos v where p_kind = 'video'
  ), candidates as (
    select m.* from media m
    where (p_post_id is null or m.id in (
      select u.media_id from placements u where u.post_id = p_post_id
    )) and (query_text = '' or strpos(lower(m.id), query_text) > 0 or m.id in (
      select u.media_id from placements u
      where (strpos(lower(u.title), query_text) > 0 or strpos(lower(u.slug), query_text) > 0
          or strpos(lower(coalesce(u.alt, '')), query_text) > 0
          or strpos(lower(coalesce(u.caption, '')), query_text) > 0)
    ))
    order by m.created_at desc, m.id desc limit p_limit + 1 offset p_offset
  ), page as (
    select * from candidates order by created_at desc, id desc limit p_limit
  ), items as (
    select m.created_at, m.id, jsonb_build_object(
      'id', m.id, 'kind', m.kind, 'createdAt', m.created_at,
      'label', coalesce(details.alt, details.caption,
        case when m.kind = 'image' then 'Image ' || left(m.id, 8) else 'Video ' || m.id end),
      'alt', details.alt,
      'visibility', jsonb_build_object(
        'draft', details.draft, 'published', details.published,
        'history', details.history, 'pending', details.pending),
      'usageCount', details.usage_count,
      'usedIn', coalesce(usage.items, '[]'::jsonb)
    ) as item
    from page m
    cross join lateral (
      select
        (array_agg(nullif(btrim(u.alt), '') order by
          case u.visibility when 'draft' then 0 when 'published' then 1 else 2 end,
          u.revision desc, u.source_id) filter (where nullif(btrim(u.alt), '') is not null))[1] as alt,
        (array_agg(nullif(btrim(u.caption), '') order by u.revision desc, u.source_id)
          filter (where nullif(btrim(u.caption), '') is not null))[1] as caption,
        coalesce(bool_or(u.visibility = 'draft'), false) as draft,
        coalesce(bool_or(u.visibility = 'published'), false) as published,
        coalesce(bool_or(u.visibility = 'history'), false) as history,
        coalesce(bool_or(u.visibility = 'pending'), false) as pending,
        count(distinct (u.post_id, u.visibility, u.source_id)) as usage_count
      from placements u where u.media_id = m.id
    ) details
    cross join lateral (
      select jsonb_agg(jsonb_build_object(
        'postId', u.post_id, 'title', u.title, 'slug', u.slug,
        'visibility', u.visibility, 'revision', u.revision
      ) order by u.priority, u.title, u.post_id, u.revision desc, u.source_id) as items
      from (
        select distinct u.post_id, u.title, u.slug, u.visibility, u.revision, u.source_id,
          case u.visibility when 'published' then 0 when 'draft' then 1 when 'pending' then 2 else 3 end as priority
        from placements u
        where u.media_id = m.id
        order by priority, title, post_id, revision desc, source_id limit 12
      ) u
    ) usage
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(item order by created_at desc, id desc) from items), '[]'::jsonb),
    'nextOffset', case when (select count(*) from candidates) > p_limit and p_offset + p_limit <= 10000
      then p_offset + p_limit else null end,
    'limit', p_limit,
    'historyCoverage', 'saved-drafts-and-publication-journal'
  ) into result;
  return result;
end;
$$;
revoke all on function public.anya_work_list_media(text, text, uuid, integer, integer)
  from public, anon, authenticated;
grant execute on function public.anya_work_list_media(text, text, uuid, integer, integer) to service_role;

commit;
