-- Anya-only blog/resume. Local migration source; deployment requires separate approval.
-- Drafts, asset metadata, and the durable media-reference journal are server-only.
begin;

create table public.anya_work_categories (
  id uuid primary key,
  name text not null check (length(btrim(name)) between 1 and 100 and public.anya_safe_text(name)),
  position integer not null check (position between 0 and 29)
);
create unique index anya_work_categories_name_idx on public.anya_work_categories(lower(btrim(name)));
insert into public.anya_work_categories values
  ('00000000-0000-4000-8000-000000000101', 'Film projects', 0),
  ('00000000-0000-4000-8000-000000000102', 'Social media', 1),
  ('00000000-0000-4000-8000-000000000103', 'TVM Productions', 2);
create table public.anya_work_settings (
  id boolean primary key default true check (id),
  category_revision integer not null default 0 check (category_revision >= 0)
);
insert into public.anya_work_settings(id) values (true);

create function public.anya_work_blocks_valid(blocks jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare b jsonb; link jsonb; previous_end integer; total integer := 0;
begin
  if jsonb_typeof(blocks) is distinct from 'array' or jsonb_array_length(blocks) > 200
     or octet_length(blocks::text) > 160000 then return false; end if;
  for b in select value from jsonb_array_elements(blocks) loop
    if jsonb_typeof(b) is distinct from 'object' then return false; end if;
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
         or jsonb_typeof(b->'alt') is distinct from 'string' or not public.anya_has_text(b->>'alt')
         or not public.anya_safe_text(b->>'alt') or public.anya_text_length(b->>'alt') > 500 then return false; end if;
    elsif b->>'type' = 'video' then
      if jsonb_typeof(b->'videoId') is distinct from 'string'
         or b->>'videoId' !~ '^[a-zA-Z0-9_-]{1,128}$' then return false; end if;
    else return false;
    end if;
  end loop;
  return total <= 60000;
exception when others then return false;
end;
$$;

create table public.anya_work_assets (
  id uuid primary key,
  kind text not null check (kind in ('image', 'pdf')),
  storage_key text not null unique,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size integer not null check (size between 1 and 4194304),
  content_type text not null check (content_type in ('image/webp', 'application/pdf')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check ((kind = 'image' and content_type = 'image/webp' and storage_key = 'work/images/' || id::text || '.webp')
    or (kind = 'pdf' and content_type = 'application/pdf' and storage_key = 'work/resumes/' || id::text || '.pdf'))
);
create index anya_work_assets_created_by_idx on public.anya_work_assets(created_by);
create table public.anya_work_videos (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index anya_work_videos_created_by_idx on public.anya_work_videos(created_by);
create table public.anya_work_posts (
  id uuid primary key,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 100),
  title text not null check (public.anya_has_text(title) and public.anya_safe_text(title) and public.anya_text_length(title) <= 200),
  category_id uuid not null references public.anya_work_categories(id),
  blocks jsonb not null default '[]' check (public.anya_work_blocks_valid(blocks)),
  revision integer not null default 0 check (revision >= 0),
  published_revision integer,
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id)
);
create index anya_work_posts_category_idx on public.anya_work_posts(category_id);
create index anya_work_posts_created_by_idx on public.anya_work_posts(created_by);
create table public.anya_work_publications (
  id uuid primary key,
  post_id uuid not null references public.anya_work_posts(id),
  revision integer not null,
  action text not null check (action in ('publish', 'unpublish')),
  state text not null default 'preparing' check (state in ('preparing', 'committed', 'aborted')),
  title text not null,
  category_id uuid not null references public.anya_work_categories(id),
  blocks jsonb not null,
  lease_until timestamptz not null default now() + interval '2 minutes',
  created_at timestamptz not null default now()
);
create index anya_work_publications_post_idx on public.anya_work_publications(post_id);
create index anya_work_publications_category_idx on public.anya_work_publications(category_id);
create unique index anya_work_publications_preparing_idx on public.anya_work_publications(post_id) where state = 'preparing';
create table public.anya_work_video_refs (
  operation_id uuid not null references public.anya_work_publications(id),
  video_id text not null references public.anya_work_videos(id),
  reference text not null,
  desired boolean not null default true,
  synced boolean not null default false,
  primary key (operation_id, video_id)
);
create index anya_work_video_refs_video_idx on public.anya_work_video_refs(video_id);
create index anya_work_video_refs_pending_idx on public.anya_work_video_refs(operation_id) where not desired and not synced;
create table public.anya_work_published_posts (
  slug text primary key,
  post_id uuid not null unique references public.anya_work_posts(id),
  operation_id uuid not null unique references public.anya_work_publications(id),
  title text not null,
  category_id uuid not null references public.anya_work_categories(id),
  blocks jsonb not null check (public.anya_work_blocks_valid(blocks)),
  published_at timestamptz not null default now()
);
create index anya_work_published_posts_category_idx on public.anya_work_published_posts(category_id);
create table public.anya_work_resume (
  id boolean primary key default true check (id),
  asset_id uuid not null references public.anya_work_assets(id),
  updated_at timestamptz not null default now()
);
create index anya_work_resume_asset_idx on public.anya_work_resume(asset_id);

-- No direct client write access, including authenticated users. The server first
-- checks existing anya_is_editor() membership; privileged RPCs are service-only.
alter table public.anya_work_categories enable row level security;
alter table public.anya_work_settings enable row level security;
alter table public.anya_work_assets enable row level security;
alter table public.anya_work_videos enable row level security;
alter table public.anya_work_posts enable row level security;
alter table public.anya_work_publications enable row level security;
alter table public.anya_work_video_refs enable row level security;
alter table public.anya_work_published_posts enable row level security;
alter table public.anya_work_resume enable row level security;
revoke all on public.anya_work_categories, public.anya_work_settings, public.anya_work_assets, public.anya_work_videos,
  public.anya_work_posts, public.anya_work_publications, public.anya_work_video_refs,
  public.anya_work_published_posts, public.anya_work_resume from public, anon, authenticated;
grant select, insert, update, delete on public.anya_work_categories, public.anya_work_settings, public.anya_work_assets,
  public.anya_work_videos, public.anya_work_posts, public.anya_work_publications,
  public.anya_work_video_refs, public.anya_work_published_posts, public.anya_work_resume to service_role;
grant select on public.anya_work_categories to anon, authenticated;
grant select (slug, title, category_id, blocks, published_at) on public.anya_work_published_posts to anon, authenticated;
create policy anya_work_category_read on public.anya_work_categories for select to anon, authenticated using (true);
create policy anya_work_published_read on public.anya_work_published_posts for select to anon, authenticated using (true);

create function public.anya_work_has_resume()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.anya_work_resume);
$$;
revoke all on function public.anya_work_has_resume() from public;
grant execute on function public.anya_work_has_resume() to anon, authenticated, service_role;

create function public.anya_work_get_categories()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by position), '[]'::jsonb)
      from public.anya_work_categories),
    'revision', (select category_revision from public.anya_work_settings where id = true)
  );
$$;

create function public.anya_work_set_categories(p_categories jsonb, p_revision integer, p_replacements jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare c jsonb; ids uuid[] := '{}'; touched uuid[] := '{}'; affected uuid[] := '{}';
  mapping record; locked_post record; n integer := 0; current_revision integer;
begin
  select category_revision into current_revision from public.anya_work_settings where id = true for update;
  if p_revision is null or p_revision <> current_revision then
    raise exception 'Category revision conflict' using errcode = '40001';
  end if;
  if jsonb_typeof(p_categories) is distinct from 'array'
     or jsonb_array_length(p_categories) not between 1 and 30 then
    raise exception 'Use between 1 and 30 categories' using errcode = '22023';
  end if;
  if jsonb_typeof(p_replacements) is distinct from 'object' then
    raise exception 'Invalid category replacements' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(p_replacements)) > 30 then
    raise exception 'Invalid category replacements' using errcode = '22023';
  end if;
  lock table public.anya_work_categories in share row exclusive mode;
  -- Temporarily remove names from the unique namespace so two names can swap.
  update public.anya_work_categories set name = 'temporary-' || gen_random_uuid()::text;
  for c in select value from jsonb_array_elements(p_categories) loop
    if jsonb_typeof(c->'name') is distinct from 'string' or public.anya_text_length(c->>'name') > 100
      or not public.anya_has_text(c->>'name') or not public.anya_safe_text(c->>'name') then
      raise exception 'Invalid category' using errcode = '22023';
    end if;
    if (c->>'id')::uuid = any(ids) then raise exception 'Duplicate category' using errcode = '22023'; end if;
    ids := array_append(ids, (c->>'id')::uuid);
    insert into public.anya_work_categories(id, name, position) values ((c->>'id')::uuid, btrim(c->>'name'), n)
      on conflict (id) do update set name = excluded.name, position = excluded.position;
    n := n + 1;
  end loop;
  select coalesce(array_agg(id), '{}'::uuid[]) into touched from public.anya_work_categories where not (id = any(ids));
  for mapping in select key, value from jsonb_each_text(p_replacements) loop
    if mapping.key::uuid = any(ids) or not (mapping.value::uuid = any(ids))
       or not exists (select 1 from public.anya_work_categories where id = mapping.key::uuid) then
      raise exception 'Replace only a removed category with a kept category' using errcode = '22023';
    end if;
    touched := array_append(touched, mapping.value::uuid);
  end loop;
  -- Same post-lock ordering as publication. A concurrent begin cannot sneak in
  -- after the preparing check while a category/snapshot is being reassigned.
  for locked_post in select id from public.anya_work_posts where category_id = any(touched)
      or id in (select post_id from public.anya_work_published_posts where category_id = any(touched))
      order by id for update loop
    affected := array_append(affected, locked_post.id);
  end loop;
  if exists (select 1 from public.anya_work_publications where state = 'preparing'
      and (category_id = any(touched) or post_id = any(affected))) then
    raise exception 'Publication in progress; retry shortly' using errcode = '55P03';
  end if;
  -- Invalidate editors only for posts whose draft or public category actually
  -- moves. Never replace a public title/body with its potentially private draft.
  update public.anya_work_posts p set
    category_id = coalesce((p_replacements->>p.category_id::text)::uuid, p.category_id),
    revision = p.revision + 1,
    published_revision = case when p.published_revision = p.revision then p.revision + 1 else p.published_revision end,
    updated_at = now()
    where p_replacements ? p.category_id::text or p.id in (
      select post_id from public.anya_work_published_posts where p_replacements ? category_id::text
    );
  update public.anya_work_published_posts set category_id = (p_replacements->>category_id::text)::uuid
    where p_replacements ? category_id::text;
  -- Journal rows are historical, not a category reference: use the current post's
  -- category for retired operations before checking real draft/published references.
  update public.anya_work_publications o set category_id = coalesce((p_replacements->>o.category_id::text)::uuid, p.category_id)
    from public.anya_work_posts p where o.post_id = p.id and o.state <> 'preparing'
      and not (o.category_id = any(ids));
  delete from public.anya_work_categories where not (id = any(ids));
  update public.anya_work_settings set category_revision = category_revision + 1 where id = true;
end;
$$;

create function public.anya_work_abort_publication(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.anya_work_publications set state = 'aborted' where id = p_id and state = 'preparing';
  if found then update public.anya_work_video_refs set desired = false, synced = false where operation_id = p_id; end if;
end;
$$;

create function public.anya_work_expire_publications()
returns void language plpgsql security definer set search_path = '' as $$
declare p record; o record;
begin
  for p in select id from public.anya_work_posts where id in (
    select post_id from public.anya_work_publications where state = 'preparing' and lease_until < now()
  ) order by id for update loop
    for o in select id from public.anya_work_publications
      where post_id = p.id and state = 'preparing' and lease_until < now() loop
      perform public.anya_work_abort_publication(o.id);
    end loop;
  end loop;
end;
$$;

create function public.anya_work_save_post(p_id uuid, p_revision integer, p_title text, p_category_id uuid, p_blocks jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.anya_work_posts;
begin
  select * into p from public.anya_work_posts where id = p_id for update;
  if not found then raise exception 'Post not found' using errcode = 'P0002'; end if;
  if p.revision <> p_revision or p_revision is null then raise exception 'Revision conflict' using errcode = '40001'; end if;
  if exists (select 1 from public.anya_work_publications where post_id = p_id and state = 'preparing') then
    raise exception 'Publication in progress; retry shortly' using errcode = '55P03';
  end if;
  if not public.anya_work_blocks_valid(p_blocks) then raise exception 'Invalid blocks' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_blocks) b where b->>'type' = 'image' and not exists (
    select 1 from public.anya_work_assets a where a.id = (b->>'assetId')::uuid and a.kind = 'image'
  )) or exists (select 1 from jsonb_array_elements(p_blocks) b where b->>'type' = 'video' and not exists (
    select 1 from public.anya_work_videos v where v.id = b->>'videoId'
  )) then raise exception 'Unknown asset' using errcode = '22023'; end if;
  update public.anya_work_posts set title = p_title, category_id = p_category_id, blocks = p_blocks,
    revision = revision + 1, updated_at = now() where id = p_id returning * into p;
  return to_jsonb(p);
end;
$$;

create function public.anya_work_create_post(p_id uuid, p_slug text, p_title text, p_category_id uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.anya_work_posts(id, slug, title, category_id, created_by)
    values (p_id, p_slug, p_title, p_category_id, p_user);
end;
$$;

create function public.anya_work_begin_publication(p_id uuid, p_revision integer, p_action text, p_operation uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.anya_work_posts; o public.anya_work_publications;
begin
  select * into p from public.anya_work_posts where id = p_id for update;
  if not found then raise exception 'Post not found' using errcode = 'P0002'; end if;
  if p.revision <> p_revision or p_revision is null then raise exception 'Revision conflict' using errcode = '40001'; end if;
  if exists (select 1 from public.anya_work_publications where post_id = p_id and state = 'preparing') then
    raise exception 'Publication in progress; retry shortly' using errcode = '55P03';
  end if;
  insert into public.anya_work_publications(id, post_id, revision, action, title, category_id, blocks)
    values (p_operation, p.id, p.revision, p_action, p.title, p.category_id, p.blocks) returning * into o;
  if p_action = 'publish' then
    insert into public.anya_work_video_refs(operation_id, video_id, reference)
      select distinct o.id, b->>'videoId', 'anya-work:' || p.id::text || ':' || o.id::text
      from jsonb_array_elements(p.blocks) b where b->>'type' = 'video';
  end if;
  return to_jsonb(o);
end;
$$;

create function public.anya_work_touch_publication(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.anya_work_publications set lease_until = now() + interval '2 minutes'
    where id = p_id and state = 'preparing' and lease_until > now();
  return found;
end;
$$;

create function public.anya_work_finish_publication(p_id uuid, p_blocks jsonb)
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
    insert into public.anya_work_published_posts(slug, post_id, operation_id, title, category_id, blocks)
      values (p.slug, p.id, o.id, o.title, o.category_id, p_blocks)
      on conflict (slug) do update set operation_id = excluded.operation_id, title = excluded.title,
        category_id = excluded.category_id, blocks = excluded.blocks, published_at = now();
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

create function public.anya_work_replace_resume(p_asset uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.anya_work_assets where id = p_asset and kind = 'pdf') then
    raise exception 'Invalid resume' using errcode = '22023';
  end if;
  insert into public.anya_work_resume(id, asset_id) values (true, p_asset)
    on conflict (id) do update set asset_id = excluded.asset_id, updated_at = now();
end;
$$;

revoke all on function public.anya_work_blocks_valid(jsonb) from public, anon, authenticated;
revoke all on function public.anya_work_get_categories(), public.anya_work_set_categories(jsonb, integer, jsonb),
  public.anya_work_abort_publication(uuid), public.anya_work_expire_publications(),
  public.anya_work_save_post(uuid, integer, text, uuid, jsonb),
  public.anya_work_create_post(uuid, text, text, uuid, uuid),
  public.anya_work_begin_publication(uuid, integer, text, uuid),
  public.anya_work_touch_publication(uuid), public.anya_work_finish_publication(uuid, jsonb),
  public.anya_work_replace_resume(uuid) from public, anon, authenticated;
grant execute on function public.anya_work_get_categories(), public.anya_work_set_categories(jsonb, integer, jsonb),
  public.anya_work_abort_publication(uuid), public.anya_work_expire_publications(),
  public.anya_work_save_post(uuid, integer, text, uuid, jsonb),
  public.anya_work_create_post(uuid, text, text, uuid, uuid),
  public.anya_work_begin_publication(uuid, integer, text, uuid),
  public.anya_work_touch_publication(uuid), public.anya_work_finish_publication(uuid, jsonb),
  public.anya_work_replace_resume(uuid) to service_role;

commit;
