begin;
set local lock_timeout = '3s';

-- The newest journal row is the saved draft. All writers lock the existing
-- singleton public row before reading or appending revisions.
create table private.anya_homepage_history (
  revision integer primary key check (revision >= 0),
  document jsonb not null check (public.anya_document_is_valid(document)),
  base_published_revision integer not null check (base_published_revision >= 0),
  updated_at timestamptz not null default clock_timestamp()
);
create table private.anya_homepage_media_refs (
  media_id text primary key
);
alter table private.anya_homepage_history enable row level security;
alter table private.anya_homepage_media_refs enable row level security;
revoke all on private.anya_homepage_history, private.anya_homepage_media_refs
  from public, anon, authenticated, service_role;

create function private.anya_homepage_check_contact(contact jsonb)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(contact) is distinct from 'object'
     or jsonb_typeof(contact->'message') is distinct from 'string'
     or not public.anya_has_text(contact->>'message')
     or not public.anya_safe_text(contact->>'message')
     or public.anya_text_length(contact->>'message') > 600
     or jsonb_typeof(contact->'email') is distinct from 'string'
     or public.anya_text_length(contact->>'email') > 254
     or (contact->>'email') !~ '^[a-zA-Z0-9_+-]+(\.[a-zA-Z0-9_+-]+)*@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$'
     or split_part(contact->>'email', '@', 2) ~ '(^|\.)-|-(\.|$)'
     or jsonb_typeof(contact->'linkedin') is distinct from 'string'
     or not public.anya_http_url_is_valid(contact->>'linkedin')
     or (contact->>'linkedin') !~ '^https://([a-zA-Z0-9-]+\.)*linkedin\.com/.+$'
     or (contact->>'linkedin') ~ '[\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]' then
    raise exception 'Invalid contact details' using errcode = '22023';
  end if;
end;
$$;

create or replace function private.anya_check_contact()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.document ? 'contact' then
    perform private.anya_homepage_check_contact(new.document->'contact');
  elsif old.document ? 'contact' then
    new.document := jsonb_set(new.document, '{contact}', old.document->'contact');
  end if;
  return new;
end;
$$;

create function private.anya_homepage_check_slots(slots jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare
  slot jsonb;
  selected_slug text;
  seen text[] := '{}';
begin
  if jsonb_typeof(slots) is distinct from 'array' or jsonb_array_length(slots) <> 3 then
    raise exception 'Invalid case study slots' using errcode = '22023';
  end if;
  for slot in select value from jsonb_array_elements(slots) loop
    if jsonb_typeof(slot->'label') is distinct from 'string'
       or ((slot->>'label') <> '' and not public.anya_has_text(slot->>'label'))
       or not public.anya_safe_text(slot->>'label') or public.anya_text_length(slot->>'label') > 40 then
      raise exception 'Invalid tab label' using errcode = '22023';
    end if;
    if slot->'slug' = 'null'::jsonb then continue; end if;
    selected_slug := slot->>'slug';
    if jsonb_typeof(slot->'slug') is distinct from 'string'
       or selected_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(selected_slug) > 100 or selected_slug = any(seen) then
      raise exception 'Invalid featured project' using errcode = '22023';
    end if;
    seen := array_append(seen, selected_slug);
  end loop;
end;
$$;

create or replace function private.anya_check_case_studies()
returns trigger language plpgsql set search_path = '' as $$
declare selected_slug text;
begin
  if not (new.document ? 'caseStudies') then
    if old.document ? 'caseStudies' then
      new.document := jsonb_set(new.document, '{caseStudies}', old.document->'caseStudies');
    end if;
    return new;
  end if;
  perform private.anya_homepage_check_slots(new.document->'caseStudies');
  for selected_slug in
    select slot->>'slug' from jsonb_array_elements(new.document->'caseStudies') slot
      where slot->>'slug' is not null order by 1
  loop
    if not coalesce(old.document->'caseStudies' @> jsonb_build_array(jsonb_build_object('slug', selected_slug)), false) then
      perform 1 from public.anya_work_published_posts where slug = selected_slug for key share;
      if not found then raise exception 'Featured project is not published' using errcode = '23503'; end if;
    end if;
  end loop;
  return new;
end;
$$;

create function private.anya_homepage_keep_media() returns trigger
language plpgsql set search_path = '' as $$
declare reference record;
begin
  -- Share the removal RPC's lock namespace and order: advisory lock, then
  -- asset row. Protect normal placements AND pasted/encoded asset links.
  for reference in
    select asset_id, bool_or(homepage_image) as homepage_image from (
      select t as asset_id, false as homepage_image from private.anya_link_targets(new.document) t
      union all
      select link #>> '{image,id}', true from jsonb_array_elements(new.document->'links') link
        where link #>> '{image,kind}' = 'upload'
      union all
      select id, true from jsonb_array_elements_text(new.document->'contactStills') id
    ) refs group by asset_id order by asset_id
  loop
    perform pg_advisory_xact_lock_shared(hashtextextended('anya:upload:' || reference.asset_id, 0));
    if exists (select 1 from private.anya_media_removals where media_id = reference.asset_id) then
      raise exception 'Unknown asset' using errcode = '22023';
    end if;
    if reference.homepage_image then
      perform 1 from public.anya_portfolio_assets where id = reference.asset_id::uuid and status in ('ready', 'published') for key share;
      if not found then raise exception 'Unknown homepage image' using errcode = '22023'; end if;
    end if;
    insert into private.anya_homepage_media_refs values (reference.asset_id) on conflict do nothing;
  end loop;
  return new;
end;
$$;
create trigger anya_homepage_keep_media after insert on private.anya_homepage_history
for each row execute function private.anya_homepage_keep_media();

-- Keep the inspection and removal RPCs on the same view, including its
-- existing project, asset and pending-removal protection.
create or replace view private.anya_uploads as
with linked as (
  select distinct target from (
    select document from public.anya_portfolio_content
    union all select blocks from public.anya_work_posts
    union all select blocks from public.anya_work_post_history
    union all select blocks from public.anya_work_publications
    union all select blocks from public.anya_work_published_posts
  ) documents cross join lateral private.anya_link_targets(document) as target
), uses as (
  select kind, media_id, count(*) as placements, bool_or(visibility = 'published') as used_in_published_project,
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
    when linked.target is not null then 'Used by a saved link'
    when refs.media_id is not null then 'Used by a saved homepage revision' end) as protected,
  false as pending, coalesce(uses.used_in_published_project, false) as used_in_published_project
from uploads u left join uses using(kind, media_id) left join linked on linked.target = u.media_id
left join private.anya_homepage_media_refs refs on refs.media_id = u.media_id
union all
select kind, media_id, uploaded_at, null, null, null, null, 0, null, null, true, false
from private.anya_media_removals where finished_at is null;

create or replace function public.anya_inspect_uploads(p_kind text, p_offset integer, p_id text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', media_id, 'kind', kind, 'createdAt', created_at, 'size', size, 'dimensions', dimensions,
    'label', label, 'placements', placements, 'locations', coalesce(locations, '{}'),
    'usedInPublishedProject', used_in_published_project, 'blocked', protected, 'pending', pending
  ) order by created_at desc, kind, media_id), '[]'::jsonb) from (
    select * from private.anya_uploads where (p_kind = 'all' or kind = p_kind)
      and (p_id is null or media_id = p_id)
    order by created_at desc, kind, media_id limit 13 offset p_offset
  ) page;
$$;

-- Canonical private snapshots store the effective defaults, so restoring a
-- pre-Contact/pre-Selected-work version also restores those sections.
create function private.anya_homepage_document(p_document jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select '{
    "contact": {
      "message":"I’m looking for a job or internship in media and film. Feel free to reach out by email or connect with me on LinkedIn.",
      "email":"anyakasurii@gmail.com",
      "linkedin":"https://www.linkedin.com/in/anya-kasuri-75182322a/"
    },
    "caseStudies":[{"label":"","slug":null},{"label":"","slug":null},{"label":"","slug":null}],
    "contactStills":[]
  }'::jsonb || p_document;
$$;

create function private.anya_homepage_record(p_document jsonb, p_revision integer, p_updated_at timestamptz)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('document', p_document, 'revision', p_revision, 'updated_at', p_updated_at);
$$;

create function private.anya_homepage_state()
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'draft', (select private.anya_homepage_record(document, revision, updated_at)
      from private.anya_homepage_history order by revision desc limit 1),
    'published', (select private.anya_homepage_record(private.anya_homepage_document(document), revision, updated_at)
      from public.anya_portfolio_content where id),
    'hasResume', public.anya_work_has_resume()
  );
$$;

create function private.anya_homepage_membership_lock(p_user uuid) returns void
language sql set search_path = '' as $$
  -- Serialize with the shared CMS grant/revoke transaction, including first grants.
  select pg_catalog.pg_advisory_xact_lock_shared(
    pg_catalog.hashtextextended('cms-membership:anya:' || p_user::text, 0)
  );
$$;

create function private.anya_homepage_editor() returns void
language plpgsql set search_path = '' as $$
begin
  perform private.anya_homepage_membership_lock(auth.uid());
  if public.anya_is_editor() is not true then
    raise exception 'Anya editor access required' using errcode = '42501';
  end if;
end;
$$;

create function private.anya_homepage_lock(p_revision integer, p_published_revision integer default null)
returns public.anya_portfolio_content language plpgsql set search_path = '' as $$
declare live public.anya_portfolio_content;
begin
  select * into strict live from public.anya_portfolio_content where id for update;
  if p_revision is distinct from (select revision from private.anya_homepage_history order by revision desc limit 1)
     or (p_published_revision is not null and p_published_revision is distinct from live.revision) then
    raise exception 'Homepage revision conflict' using errcode = '40001';
  end if;
  return live;
end;
$$;

create function public.anya_homepage_get()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.anya_homepage_editor();
  if not exists (select 1 from private.anya_homepage_history) then
    perform id from public.anya_portfolio_content where id for update;
    insert into private.anya_homepage_history(revision, document, base_published_revision, updated_at)
      select 0, private.anya_homepage_document(document), revision, updated_at from public.anya_portfolio_content where id
      on conflict (revision) do nothing;
  end if;
  return private.anya_homepage_state();
end;
$$;

create function public.anya_homepage_history(p_before integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.anya_homepage_editor();
  if p_before < 0 then raise exception 'Invalid history cursor' using errcode = '22023'; end if;
  return (
    with candidates as materialized (
      select revision, updated_at from private.anya_homepage_history
      where revision < coalesce(p_before::bigint, 2147483648)
      order by revision desc limit 21
    ), page as (
      select * from candidates order by revision desc limit 20
    )
    select jsonb_build_object(
      'versions', (select coalesce(jsonb_agg(jsonb_build_object(
        'revision', revision, 'updated_at', updated_at
      ) order by revision desc), '[]'::jsonb) from page),
      'nextBefore', case when (select count(*) from candidates) > 20
        then (select min(revision) from page) else null end
    )
  );
end;
$$;

create function public.anya_homepage_history_version(p_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare version jsonb;
begin
  perform private.anya_homepage_editor();
  select private.anya_homepage_record(document, revision, updated_at) into strict version
    from private.anya_homepage_history where revision = p_revision;
  return version;
end;
$$;

create table private.anya_homepage_idn_hosts (
  hostname text collate "C" primary key check (
    octet_length(hostname) <= 2048 and hostname ~ '^[a-z0-9._-]+$' and hostname ~ '(^|\.)xn--'
  )
);
alter table private.anya_homepage_idn_hosts enable row level security;
revoke all on private.anya_homepage_idn_hosts from public, anon, authenticated, service_role;

create function public.anya_homepage_attest_hosts(p_hosts text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_hosts is null or cardinality(p_hosts) not between 1 and 50 then
    raise exception 'Invalid hostname list' using errcode = '22023';
  end if;
  insert into private.anya_homepage_idn_hosts(hostname)
    select distinct unnest(p_hosts) order by 1 on conflict do nothing;
end;
$$;
revoke all on function public.anya_homepage_attest_hosts(text[]) from public, anon, authenticated, service_role;
grant execute on function public.anya_homepage_attest_hosts(text[]) to service_role;

create function private.anya_homepage_check_link(href text)
returns void language plpgsql stable set search_path = '' as $$
declare
  link_host text;
  ip text;
begin
  -- The path, special query and fragment use different browser escape sets.
  if not public.anya_http_url_is_valid(href) or href collate "C" ~ '[^!-~]'
     or href !~ '^https?://[^/?#]+/[^?#"<>`{}^|]*(\?[^#"''<>]*)?(#[^"<>`]*)?$' then
    raise exception 'Invalid serialized link address' using errcode = '22023';
  end if;
  ip := substring(href from '^https?://\[([^]]+)\]');
  if ip is not null then
    -- PostgreSQL prints some IPv4-compatible and mapped addresses with a
    -- dotted suffix. Browsers use hexadecimal groups for those addresses.
    if ip ~ '\.' or (host(ip::inet) <> ip and
        ip !~ '^::(ffff:0|(?:ffff:)?[1-9a-f][0-9a-f]{0,3}):(0|[1-9a-f][0-9a-f]{0,3})$') then
      raise exception 'Invalid serialized IPv6 host' using errcode = '22023';
    end if;
    return;
  end if;
  link_host := substring(href from '^https?://([^/:]+)');
  if link_host ~* '(^|\.)0x\.?$' or (link_host ~ '^[0-9.]+$' and link_host ~ '(^|\.)0[0-9]') then
    raise exception 'Invalid serialized numeric host' using errcode = '22023';
  end if;
  if link_host ~* '(^|\.)xn--' and not exists (
    select 1 from private.anya_homepage_idn_hosts h where h.hostname = link_host
  ) then raise exception 'International hostname needs validation' using errcode = 'PT428'; end if;
end;
$$;

create function private.anya_homepage_check_draft(p_document jsonb)
returns void language plpgsql stable set search_path = '' as $$
begin
  perform private.anya_homepage_check_link(link.href)
    from jsonb_to_recordset(p_document->'links') as link(href text);
  if p_document ? 'contact' then perform private.anya_homepage_check_contact(p_document->'contact'); end if;
  if p_document ? 'caseStudies' then perform private.anya_homepage_check_slots(p_document->'caseStudies'); end if;
  if p_document ? 'contactStills' and (
       jsonb_typeof(p_document->'contactStills') is distinct from 'array'
       or jsonb_array_length(p_document->'contactStills') > 40
       or exists (select 1 from jsonb_array_elements(p_document->'contactStills') value
         where jsonb_typeof(value) <> 'string' or (value #>> '{}') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
       or jsonb_array_length(p_document->'contactStills') <>
         (select count(distinct value) from jsonb_array_elements(p_document->'contactStills') value)
  ) then raise exception 'Invalid contact stills' using errcode = '22023'; end if;
end;
$$;

create function public.anya_homepage_save(p_revision integer, p_document jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare draft private.anya_homepage_history;
begin
  perform private.anya_homepage_editor();
  if p_revision is null then raise exception 'Homepage revision required' using errcode = '22023'; end if;
  perform private.anya_homepage_lock(p_revision);
  select * into strict draft from private.anya_homepage_history where revision = p_revision;
  if jsonb_typeof(p_document) is distinct from 'object' then
    raise exception 'Invalid paragraph' using errcode = '22023';
  end if;
  -- Missing settings on older documents do not authorize retiring them.
  p_document := (draft.document - 'version' - 'segments' - 'links') || p_document;
  perform private.anya_homepage_check_draft(p_document);
  if p_document is distinct from draft.document then
    insert into private.anya_homepage_history(revision, document, base_published_revision)
      values (p_revision + 1, p_document, draft.base_published_revision);
  end if;
  return private.anya_homepage_state();
end;
$$;

create function public.anya_homepage_restore(p_revision integer, p_source_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare source jsonb;
begin
  perform private.anya_homepage_editor();
  if p_revision is null then raise exception 'Homepage revision required' using errcode = '22023'; end if;
  perform private.anya_homepage_lock(p_revision);
  select document into strict source from private.anya_homepage_history where revision = p_source_revision;
  perform private.anya_homepage_check_draft(source);
  insert into private.anya_homepage_history(revision, document, base_published_revision)
    select p_revision + 1, source, base_published_revision from private.anya_homepage_history where revision = p_revision;
  return private.anya_homepage_state();
end;
$$;

create function private.anya_homepage_write_live(p_document jsonb, p_user uuid)
returns public.anya_portfolio_content language plpgsql set search_path = '' as $$
declare live public.anya_portfolio_content;
begin
  if not public.anya_document_is_valid(p_document) then raise exception 'Invalid paragraph' using errcode = '22023'; end if;
  perform private.anya_homepage_check_draft(p_document);
  if exists (
    select 1 from jsonb_array_elements(p_document->'links') link where link #>> '{image,kind}' = 'upload'
      and not exists (select 1 from public.anya_portfolio_assets
        where id = (link #>> '{image,id}')::uuid and status = 'published')
  ) then raise exception 'Image not published' using errcode = '22023'; end if;
  update public.anya_portfolio_content set document = p_document, revision = revision + 1,
    updated_at = clock_timestamp(), updated_by = p_user where id returning * into strict live;
  return live;
end;
$$;

create function public.anya_homepage_publish(p_revision integer, p_published_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare live public.anya_portfolio_content;
declare draft private.anya_homepage_history;
begin
  perform private.anya_homepage_editor();
  if p_revision is null or p_published_revision is null then
    raise exception 'Homepage revisions required' using errcode = '22023';
  end if;
  live := private.anya_homepage_lock(p_revision, p_published_revision);
  select * into strict draft from private.anya_homepage_history where revision = p_revision;
  if draft.base_published_revision <> live.revision then
    raise exception 'Homepage revision conflict' using errcode = '40001';
  end if;
  live := private.anya_homepage_write_live(draft.document, auth.uid());
  insert into private.anya_homepage_history(revision, document, base_published_revision)
    values (p_revision + 1, live.document, live.revision);
  return private.anya_homepage_state();
end;
$$;

create function public.anya_homepage_resume(
  p_revision integer, p_published_revision integer, p_contact jsonb, p_asset uuid, p_user uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare live public.anya_portfolio_content;
declare draft private.anya_homepage_history;
declare previous_asset uuid;
declare coordinated boolean;
begin
  -- Only the editor's server can attest verified bytes, and only for a
  -- registered asset uploaded by the same authorised editor.
  perform private.anya_homepage_membership_lock(p_user);
  perform 1 from private.cms_memberships where project = 'anya' and user_id = p_user and state = 'active';
  if not found then
    raise exception 'Anya editor access required' using errcode = '42501';
  end if;
  if p_revision is null or p_published_revision is null then
    raise exception 'Homepage revisions required' using errcode = '22023';
  end if;
  live := private.anya_homepage_lock(p_revision, p_published_revision);
  select * into strict draft from private.anya_homepage_history where revision = p_revision;
  if draft.base_published_revision <> live.revision then
    raise exception 'Homepage revision conflict' using errcode = '40001';
  end if;
  select asset_id into previous_asset from public.anya_work_resume where id;
  coordinated := previous_asset is null or p_asset is null;
  if previous_asset is null and p_asset is null then
    raise exception 'Résumé is no longer published' using errcode = '40001';
  end if;
  if coordinated then perform private.anya_homepage_check_contact(p_contact); end if;

  if p_asset is not null then
    perform pg_advisory_xact_lock_shared(hashtextextended('anya:upload:' || p_asset::text, 0));
    perform 1 from public.anya_work_assets
      where id = p_asset and kind = 'pdf' and created_by = p_user for key share;
    if not found then raise exception 'Invalid résumé asset' using errcode = '22023'; end if;
  end if;
  if p_asset is null then delete from public.anya_work_resume where id; end if;
  if coordinated then
    -- The existing trigger checks the new public Contact. Delete first on
    -- withdrawal; insert last for first publish. Either change can roll back.
    live := private.anya_homepage_write_live(jsonb_set(live.document, '{contact}', p_contact), p_user);
    draft.document := jsonb_set(draft.document, '{contact}', p_contact);
  else
    -- Replacements leave both documents alone, but invalidate stale reviews.
    update public.anya_portfolio_content set revision = revision + 1, updated_at = clock_timestamp(),
      updated_by = p_user where id returning * into strict live;
  end if;
  if p_asset is not null then
    insert into public.anya_work_resume(id, asset_id) values (true, p_asset)
      on conflict (id) do update set asset_id = excluded.asset_id, updated_at = clock_timestamp();
  end if;
  insert into private.anya_homepage_history(revision, document, base_published_revision)
    values (p_revision + 1, draft.document, live.revision);
  return private.anya_homepage_state();
end;
$$;

create or replace function public.anya_publish_portfolio(p_document jsonb, p_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare live public.anya_portfolio_content;
declare draft private.anya_homepage_history;
begin
  perform private.anya_homepage_editor();
  select * into strict live from public.anya_portfolio_content where id for update;
  select * into draft from private.anya_homepage_history order by revision desc limit 1;
  -- Older clients may repeat the current publication, never introduce unreviewed changes.
  if p_revision is distinct from live.revision or p_document is distinct from live.document
     or (draft.revision is not null and (draft.base_published_revision <> live.revision
       or draft.document is distinct from private.anya_homepage_document(live.document))) then
    raise exception 'Homepage revision conflict' using errcode = '40001';
  end if;
  live := private.anya_homepage_write_live(live.document, auth.uid());
  if draft.revision is not null then
    insert into private.anya_homepage_history(revision, document, base_published_revision)
      values (draft.revision + 1, private.anya_homepage_document(live.document), live.revision);
  end if;
  return jsonb_build_object('revision', live.revision, 'updated_at', live.updated_at);
end;
$$;

-- A rollback reader can still read both public routes. Older servers cannot
-- publish an unversioned PDF after this migration; use the reviewed operation.
create or replace function public.anya_work_replace_resume(p_asset uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Reload the editor before publishing the résumé' using errcode = '40001';
end;
$$;
revoke insert, update, delete, truncate on public.anya_work_resume from service_role;
revoke insert, update, delete, truncate on public.anya_portfolio_content from service_role;

revoke all on function private.anya_homepage_check_contact(jsonb), private.anya_homepage_check_slots(jsonb),
  private.anya_homepage_check_link(text), private.anya_homepage_check_draft(jsonb),
  private.anya_homepage_keep_media(), private.anya_homepage_record(jsonb, integer, timestamptz),
  private.anya_homepage_document(jsonb),
  private.anya_homepage_state(), private.anya_homepage_membership_lock(uuid), private.anya_homepage_editor(),
  private.anya_homepage_lock(integer, integer),
  private.anya_homepage_write_live(jsonb, uuid) from public, anon, authenticated, service_role;
revoke all on function public.anya_homepage_get(), public.anya_homepage_history(integer), public.anya_homepage_history_version(integer),
  public.anya_homepage_save(integer, jsonb), public.anya_homepage_restore(integer, integer),
  public.anya_homepage_publish(integer, integer), public.anya_homepage_resume(integer, integer, jsonb, uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.anya_homepage_get(), public.anya_homepage_history(integer), public.anya_homepage_history_version(integer),
  public.anya_homepage_save(integer, jsonb), public.anya_homepage_restore(integer, integer),
  public.anya_homepage_publish(integer, integer) to authenticated;
grant execute on function public.anya_homepage_resume(integer, integer, jsonb, uuid, uuid) to service_role;
commit;
