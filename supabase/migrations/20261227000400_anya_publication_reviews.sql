begin;
set local lock_timeout = '3s';

alter table public.anya_work_settings add column catalogue_revision bigint not null default 0;

alter table public.anya_work_publications
  add column review_published_revision integer,
  add column review_catalogue_revision bigint,
  add constraint anya_work_publications_review_pair check (
    (review_published_revision is null and review_catalogue_revision is null)
    or (action = 'publish' and review_published_revision is not null and review_catalogue_revision is not null)
  );

create function private.anya_work_bump_catalogue() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.anya_work_settings set catalogue_revision = catalogue_revision + 1 where id;
  return null;
end;
$$;

create trigger anya_work_review_catalogue after insert or update or delete or truncate
  on public.anya_work_published_posts for each statement execute function private.anya_work_bump_catalogue();
create trigger anya_work_review_categories after insert or update or delete or truncate
  on public.anya_work_categories for each statement execute function private.anya_work_bump_catalogue();

-- One MVCC snapshot supplies the review and the exact revisions it describes.
create function public.anya_work_review_snapshot(p_slugs text[] default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'publishedRevision', page.revision,
    'catalogueRevision', settings.catalogue_revision::text,
    'document', page.document,
    'index', jsonb_build_object('categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'posts', coalesce((
        select jsonb_agg(jsonb_build_object('slug', p.slug, 'title', p.title) order by p.published_at desc, p.slug)
        from public.anya_work_published_posts p where p.category_id = c.id
      ), '[]'::jsonb)) order by c.position)
      from public.anya_work_categories c
    ), '[]'::jsonb)),
    'selected', coalesce((
      select jsonb_agg(jsonb_build_object('slug', p.slug, 'title', p.title, 'category_id', p.category_id,
        'blocks', p.blocks, 'project_details', p.project_details))
      from public.anya_work_published_posts p
      where p.slug = any(coalesce(p_slugs, array(
        select slot->>'slug' from jsonb_array_elements(page.document->'caseStudies') slot
      )))
    ), '[]'::jsonb)
  )
  from public.anya_portfolio_content page cross join public.anya_work_settings settings
  where page.id and settings.id;
$$;

-- The catalogue settings row is already the first lock of category writes.
-- Review commits lock homepage, then settings, before locking work rows.
create function private.anya_work_check_catalogue(p_catalogue_revision text) returns void
language plpgsql set search_path = '' as $$
declare current_revision text;
begin
  select catalogue_revision::text into strict current_revision from public.anya_work_settings where id for update;
  if current_revision is distinct from p_catalogue_revision then
    raise exception 'Published catalogue changed' using errcode = 'PT412';
  end if;
end;
$$;

create function private.anya_work_check_review(p_published_revision integer, p_catalogue_revision text) returns void
language plpgsql set search_path = '' as $$
declare live_revision integer;
begin
  select revision into strict live_revision from public.anya_portfolio_content where id for update;
  if live_revision is distinct from p_published_revision then
    raise exception 'Published homepage changed' using errcode = 'PT412';
  end if;
  perform private.anya_work_check_catalogue(p_catalogue_revision);
end;
$$;

-- The CMS-only editor can get a review revision without a service client.
create function public.anya_homepage_catalogue_revision() returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform private.anya_homepage_editor();
  return (select catalogue_revision::text from public.anya_work_settings where id);
end;
$$;

create function public.anya_homepage_publish_reviewed(
  p_revision integer, p_published_revision integer, p_catalogue_revision text
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.anya_homepage_editor();
  perform private.anya_homepage_lock(p_revision, p_published_revision);
  perform private.anya_work_check_catalogue(p_catalogue_revision);
  return public.anya_homepage_publish(p_revision, p_published_revision);
end;
$$;

alter function public.anya_work_begin_publication(uuid, integer, text, uuid) set schema private;
alter function public.anya_work_touch_publication(uuid) set schema private;
alter function public.anya_work_finish_publication(uuid, jsonb) set schema private;

-- Legacy calls may withdraw a project, but may not prepare or commit a publication.
create function public.anya_work_begin_publication(p_id uuid, p_revision integer, p_action text, p_operation uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_action = 'publish' then raise exception 'Publication review required' using errcode = 'PT412'; end if;
  return private.anya_work_begin_publication(p_id, p_revision, p_action, p_operation);
end;
$$;

create function private.anya_work_require_withdrawal(p_id uuid) returns boolean
language plpgsql set search_path = '' as $$
declare operation_action text;
begin
  select action into operation_action from public.anya_work_publications where id = p_id;
  if operation_action = 'publish' then
    raise exception 'Publication review required' using errcode = 'PT412';
  end if;
  return found;
end;
$$;

create function public.anya_work_touch_publication(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.anya_work_require_withdrawal(p_id) then return false; end if;
  return private.anya_work_touch_publication(p_id);
end;
$$;

create function public.anya_work_finish_publication(p_id uuid, p_blocks jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.anya_work_settings where id for update;
  if not private.anya_work_require_withdrawal(p_id) then
    raise exception 'Operation not found' using errcode = 'P0002';
  end if;
  return private.anya_work_finish_publication(p_id, p_blocks);
end;
$$;

create function public.anya_work_begin_reviewed_publication(
  p_id uuid, p_revision integer, p_operation uuid, p_published_revision integer, p_catalogue_revision text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare prepared jsonb;
begin
  perform private.anya_work_check_review(p_published_revision, p_catalogue_revision);
  perform private.anya_work_begin_publication(p_id, p_revision, 'publish', p_operation);
  update public.anya_work_publications
    set review_published_revision = p_published_revision, review_catalogue_revision = p_catalogue_revision::bigint
    where id = p_operation returning to_jsonb(anya_work_publications) into prepared;
  return prepared;
end;
$$;

create function private.anya_work_check_original_review(
  p_id uuid, p_published_revision integer, p_catalogue_revision text
) returns boolean language plpgsql set search_path = '' as $$
declare published_revision integer; catalogue_revision text;
begin
  select review_published_revision, review_catalogue_revision::text into published_revision, catalogue_revision
    from public.anya_work_publications where id = p_id;
  if not found then return false; end if;
  if published_revision is distinct from p_published_revision or catalogue_revision is distinct from p_catalogue_revision then
    raise exception 'Operation requires its original publication review' using errcode = 'PT412';
  end if;
  return true;
end;
$$;

create function public.anya_work_touch_reviewed_publication(
  p_id uuid, p_published_revision integer, p_catalogue_revision text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform private.anya_work_check_review(p_published_revision, p_catalogue_revision);
  if not private.anya_work_check_original_review(p_id, p_published_revision, p_catalogue_revision) then return false; end if;
  return private.anya_work_touch_publication(p_id);
end;
$$;

create function public.anya_work_finish_reviewed_publication(
  p_id uuid, p_blocks jsonb, p_published_revision integer, p_catalogue_revision text
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.anya_work_check_review(p_published_revision, p_catalogue_revision);
  if not private.anya_work_check_original_review(p_id, p_published_revision, p_catalogue_revision) then
    raise exception 'Operation not found' using errcode = 'P0002';
  end if;
  return private.anya_work_finish_publication(p_id, p_blocks);
end;
$$;

revoke all on function private.anya_work_bump_catalogue(), private.anya_work_check_catalogue(text),
  private.anya_work_check_review(integer, text), private.anya_work_check_original_review(uuid, integer, text),
  private.anya_work_begin_publication(uuid, integer, text, uuid),
  private.anya_work_touch_publication(uuid), private.anya_work_finish_publication(uuid, jsonb),
  private.anya_work_require_withdrawal(uuid), public.anya_work_review_snapshot(text[]),
  public.anya_homepage_catalogue_revision(), public.anya_homepage_publish(integer, integer),
  public.anya_homepage_publish_reviewed(integer, integer, text),
  public.anya_work_begin_publication(uuid, integer, text, uuid), public.anya_work_touch_publication(uuid),
  public.anya_work_finish_publication(uuid, jsonb), public.anya_work_begin_reviewed_publication(uuid, integer, uuid, integer, text),
  public.anya_work_touch_reviewed_publication(uuid, integer, text), public.anya_work_finish_reviewed_publication(uuid, jsonb, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.anya_homepage_catalogue_revision(),
  public.anya_homepage_publish_reviewed(integer, integer, text) to authenticated;
grant execute on function public.anya_work_review_snapshot(text[]), public.anya_work_begin_publication(uuid, integer, text, uuid),
  public.anya_work_touch_publication(uuid), public.anya_work_finish_publication(uuid, jsonb),
  public.anya_work_begin_reviewed_publication(uuid, integer, uuid, integer, text),
  public.anya_work_touch_reviewed_publication(uuid, integer, text),
  public.anya_work_finish_reviewed_publication(uuid, jsonb, integer, text) to service_role;

commit;
