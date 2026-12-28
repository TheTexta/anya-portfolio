begin;
set local lock_timeout = '3s';

-- Reads the same UTF-16 and whitespace rules as the CMS without granting
-- callers access to the underlying validation functions.
create function private.anya_project_details_valid(details jsonb)
returns boolean language plpgsql immutable security definer set search_path = '' as $$
declare field text; value_text text;
begin
  if jsonb_typeof(details) is distinct from 'object' then return false; end if;
  for field, value_text in select key, value from jsonb_each_text(details) loop
    if field not in ('homepageExcerpt', 'role', 'organisation', 'year')
       or jsonb_typeof(details->field) <> 'string'
       or not public.anya_has_text(left(value_text, 1))
       or not public.anya_has_text(right(value_text, 1))
       or not public.anya_safe_text(value_text) or value_text ~ '\u007f'
       or public.anya_text_length(value_text) > (case when field = 'homepageExcerpt' then 600 else 120 end)
       or (field = 'year' and value_text collate "C" !~ '^[0-9]{4}$') then
      return false;
    end if;
  end loop;
  return true;
end;
$$;
revoke all on function private.anya_project_details_valid(jsonb) from public, anon, authenticated;
grant execute on function private.anya_project_details_valid(jsonb) to service_role;

alter table public.anya_work_posts
  add column project_details jsonb not null default '{}' check (private.anya_project_details_valid(project_details));
alter table public.anya_work_post_history
  add column project_details jsonb not null default '{}' check (private.anya_project_details_valid(project_details));
alter table public.anya_work_publications
  add column project_details jsonb not null default '{}' check (private.anya_project_details_valid(project_details)),
  add constraint anya_work_retired_project_details check (deleted_post_id is null or project_details = '{}'::jsonb);
alter table public.anya_work_published_posts
  add column project_details jsonb not null default '{}' check (private.anya_project_details_valid(project_details));
grant select (project_details) on public.anya_work_published_posts to anon, authenticated;

create or replace function public.anya_work_blocks_valid(blocks jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare b jsonb; link jsonb; previous_end integer; total integer := 0;
begin
  if jsonb_typeof(blocks) is distinct from 'array' or jsonb_array_length(blocks) > 200
     or octet_length(blocks::text) > 160000 then return false; end if;
  for b in select value from jsonb_array_elements(blocks) loop
    if jsonb_typeof(b) is distinct from 'object' then return false; end if;
    if b ?| array['track', 'transcript'] and b->>'type' is distinct from 'video' then return false; end if;
    if b ? 'caption' and (jsonb_typeof(b->'caption') is distinct from 'string'
      or public.anya_text_length(b->>'caption') > 2000 or not public.anya_safe_text(b->>'caption')) then return false; end if;
    if b->>'type' in ('paragraph', 'heading') then
      if jsonb_typeof(b->'text') is distinct from 'string' or not public.anya_has_text(b->>'text')
         or not public.anya_safe_text(b->>'text') or public.anya_text_length(b->>'text') >
         (case when b->>'type' = 'heading' then 200 else 20000 end) then return false; end if;
      total := total + public.anya_text_length(b->>'text');
      if b ? 'links' then
        if jsonb_typeof(b->'links') is distinct from 'array' or jsonb_array_length(b->'links') > 100 then return false; end if;
        previous_end := 0;
        for link in select value from jsonb_array_elements(b->'links') loop
          if jsonb_typeof(link->'start') is distinct from 'number' or jsonb_typeof(link->'end') is distinct from 'number'
             or (link->>'start')::numeric <> trunc((link->>'start')::numeric)
             or (link->>'end')::numeric <> trunc((link->>'end')::numeric)
             or (link->>'start')::integer < previous_end
             or (link->>'end')::integer <= (link->>'start')::integer
             or (link->>'end')::integer > public.anya_text_length(b->>'text')
             or jsonb_typeof(link->'href') is distinct from 'string'
             or not public.anya_http_url_is_valid(link->>'href') then return false; end if;
          previous_end := (link->>'end')::integer;
        end loop;
      end if;
    elsif b->>'type' = 'image' then
      if jsonb_typeof(b->'assetId') is distinct from 'string'
         or b->>'assetId' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or jsonb_typeof(b->'alt') is distinct from 'string'
         or not public.anya_safe_text(b->>'alt') or public.anya_text_length(b->>'alt') > 500 then return false; end if;
      if b ? 'decorative' then
        if b->'decorative' <> 'true'::jsonb or b->>'alt' <> '' then return false; end if;
      elsif not public.anya_has_text(b->>'alt') then return false;
      end if;
    elsif b->>'type' = 'video' then
      if jsonb_typeof(b->'videoId') is distinct from 'string'
         or b->>'videoId' !~ '^[a-zA-Z0-9_-]{1,128}$' then return false; end if;
      if b ? 'transcript' and (jsonb_typeof(b->'transcript') is distinct from 'string'
         or not public.anya_has_text(b->>'transcript') or not public.anya_safe_text(b->>'transcript')
         or public.anya_text_length(b->>'transcript') > 80000) then return false; end if;
      if b ? 'track' then
        if jsonb_typeof(b->'track') is distinct from 'object'
           or (b->'track') - array['kind','language','vtt'] <> '{}'::jsonb
           or jsonb_typeof(b#>'{track,kind}') is distinct from 'string'
           or b#>>'{track,kind}' not in ('captions','subtitles')
           or jsonb_typeof(b#>'{track,language}') is distinct from 'string'
           or length(b#>>'{track,language}') > 63
           or b#>>'{track,language}' !~ '^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$'
           or jsonb_typeof(b#>'{track,vtt}') is distinct from 'string'
           or not public.anya_safe_text(b#>>'{track,vtt}')
           or public.anya_text_length(b#>>'{track,vtt}') > 80000
           or ltrim(b#>>'{track,vtt}', chr(65279)) !~ E'^WEBVTT[ \\t\\r\\n]'
           or strpos(b#>>'{track,vtt}', '-->') = 0 then return false; end if;
      end if;
    else return false;
    end if;
  end loop;
  return total <= 60000;
exception when others then return false;
end;
$$;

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
      when b->>'type' = 'video' then jsonb_build_object('type', 'video', 'videoId', b->'videoId')
        || case when b ? 'caption' then jsonb_build_object('caption', b->'caption') else '{}'::jsonb end
        || case when b ? 'transcript' then jsonb_build_object('transcript', b->'transcript') else '{}'::jsonb end
        || case when b ? 'track' then jsonb_build_object('track', jsonb_build_object(
          'kind', b#>'{track,kind}', 'language', b#>'{track,language}', 'vtt', b#>'{track,vtt}')) else '{}'::jsonb end
    end order by block_position), '[]'::jsonb)
  from jsonb_array_elements(p_blocks) with ordinality blocks(b, block_position);
$$;

create or replace function private.anya_work_record_history()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.revision is distinct from old.revision then
    insert into public.anya_work_post_history(post_id, revision, title, category_id, blocks, project_details, saved_at)
      values (new.id, new.revision, new.title, new.category_id,
        private.anya_work_history_blocks(new.blocks), new.project_details, new.updated_at);
  end if;
  return new;
end;
$$;

-- Replace rather than overload so old five-argument callers remain unambiguous.
drop function public.anya_work_save_post(uuid, integer, text, uuid, jsonb);
create function public.anya_work_save_post(
  p_id uuid, p_revision integer, p_title text, p_category_id uuid, p_blocks jsonb, p_project_details jsonb default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.anya_work_posts;
begin
  select * into p from public.anya_work_posts where id = p_id for update;
  if not found then raise exception 'Post not found' using errcode = 'P0002'; end if;
  if p.revision <> p_revision or p_revision is null then raise exception 'Revision conflict' using errcode = '40001'; end if;
  if exists (select 1 from public.anya_work_publications where post_id = p_id and state = 'preparing') then
    raise exception 'Publication in progress; retry shortly' using errcode = '55P03';
  end if;
  if p_project_details is not null and not private.anya_project_details_valid(p_project_details) then
    raise exception 'Invalid project details' using errcode = '22023';
  end if;
  if not public.anya_work_blocks_valid(p_blocks) then raise exception 'Invalid blocks' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_blocks) b where b->>'type' = 'image' and not exists (
    select 1 from public.anya_work_assets a where a.id = (b->>'assetId')::uuid and a.kind = 'image'
  )) or exists (select 1 from jsonb_array_elements(p_blocks) b where b->>'type' = 'video' and not exists (
    select 1 from public.anya_work_videos v where v.id = b->>'videoId'
  )) then raise exception 'Unknown asset' using errcode = '22023'; end if;
  update public.anya_work_posts set title = p_title, category_id = p_category_id, blocks = p_blocks,
    project_details = coalesce(p_project_details, p.project_details),
    revision = revision + 1, updated_at = now() where id = p_id returning * into p;
  return to_jsonb(p);
end;
$$;
revoke all on function public.anya_work_save_post(uuid, integer, text, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.anya_work_save_post(uuid, integer, text, uuid, jsonb, jsonb) to service_role;

create or replace function public.anya_work_begin_publication(p_id uuid, p_revision integer, p_action text, p_operation uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.anya_work_posts; o public.anya_work_publications;
begin
  select * into p from public.anya_work_posts where id = p_id for update;
  if not found then raise exception 'Post not found' using errcode = 'P0002'; end if;
  if p.revision <> p_revision or p_revision is null then raise exception 'Revision conflict' using errcode = '40001'; end if;
  if exists (select 1 from public.anya_work_publications where post_id = p_id and state = 'preparing') then
    raise exception 'Publication in progress; retry shortly' using errcode = '55P03';
  end if;
  insert into public.anya_work_publications(id, post_id, revision, action, title, category_id, blocks, project_details)
    values (p_operation, p.id, p.revision, p_action, p.title, p.category_id, p.blocks, p.project_details) returning * into o;
  if p_action = 'publish' then
    insert into public.anya_work_video_refs(operation_id, video_id, reference)
      select distinct o.id, b->>'videoId', 'anya-work:' || p.id::text || ':' || o.id::text
      from jsonb_array_elements(p.blocks) b where b->>'type' = 'video';
  end if;
  return to_jsonb(o);
end;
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
    if not public.anya_work_blocks_valid(p_blocks)
      or (select coalesce(jsonb_agg(b - 'url' - 'playbackUrl' - 'posterUrl'), '[]'::jsonb)
          from jsonb_array_elements(p_blocks) b) is distinct from o.blocks or exists (
      select 1 from public.anya_work_video_refs where operation_id = o.id and (not desired or not synced)
    ) then raise exception 'Media not ready' using errcode = '22023'; end if;
    insert into public.anya_work_published_posts(slug, post_id, operation_id, title, category_id, blocks, project_details)
      values (p.slug, p.id, o.id, o.title, o.category_id, p_blocks, o.project_details)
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

create or replace function public.anya_work_delete_post(p_id uuid, p_revision integer, p_slug text)
returns uuid language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $$
declare p public.anya_work_posts;
begin
  select * into p from public.anya_work_posts where id = p_id for update;
  if not found then raise exception 'Post not found' using errcode = 'P0002'; end if;
  if p.revision is distinct from p_revision or p.slug is distinct from p_slug then
    raise exception 'Revision conflict' using errcode = '40001';
  end if;
  if p.published_revision is not null or exists (
    select 1 from public.anya_work_published_posts where post_id = p_id
  ) then raise exception 'Unpublish first' using errcode = 'PT409'; end if;
  if exists (select 1 from public.anya_work_publications where post_id = p_id and state = 'preparing')
    or exists (
      select 1 from public.anya_work_publications o
      join public.anya_work_video_refs r on r.operation_id = o.id
      where o.post_id = p_id and r.desired
    ) then raise exception 'Publication in progress' using errcode = '55P03'; end if;

  insert into private.anya_deleted_posts(id, slug) values (p.id, p.slug);
  update public.anya_work_publications
    set post_id = null, deleted_post_id = p.id, category_id = null, title = '', blocks = '[]'::jsonb,
      project_details = '{}'::jsonb
    where post_id = p.id;
  delete from public.anya_work_post_history where post_id = p.id;
  delete from public.anya_work_posts where id = p.id;
  return p.id;
end;
$$;

create or replace function private.anya_check_case_studies()
returns trigger language plpgsql set search_path = ''
as $$
declare
  slots jsonb := new.document->'caseStudies';
  slot jsonb;
  selected_slug text;
  seen text[] := '{}';
begin
  if slots is null then
    if old.document ? 'caseStudies' then
      new.document := jsonb_set(new.document, '{caseStudies}', old.document->'caseStudies');
    end if;
    return new;
  end if;
  if jsonb_typeof(slots) <> 'array' or jsonb_array_length(slots) <> 3 then
    raise exception 'Invalid case study slots' using errcode = '22023';
  end if;
  for slot in select value from jsonb_array_elements(slots) loop
    if jsonb_typeof(slot->'label') is distinct from 'string'
       or (slot->>'label' <> '' and not public.anya_has_text(slot->>'label'))
       or not public.anya_safe_text(slot->>'label')
       or public.anya_text_length(slot->>'label') > 40 then
      raise exception 'Invalid tab label' using errcode = '22023';
    end if;
    if slot->'slug' = 'null'::jsonb then continue; end if;
    selected_slug := slot->>'slug';
    if jsonb_typeof(slot->'slug') is distinct from 'string'
       or selected_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(selected_slug) > 100
       or selected_slug = any(seen) then
      raise exception 'Invalid featured project' using errcode = '22023';
    end if;
    seen := array_append(seen, selected_slug);
    if not coalesce(old.document->'caseStudies' @> jsonb_build_array(jsonb_build_object('slug', selected_slug)), false) then
      perform 1 from public.anya_work_published_posts where slug = selected_slug for key share;
      if not found then
        raise exception 'Featured project is not published' using errcode = '23503';
      end if;
    end if;
  end loop;
  return new;
end;
$$;

commit;
