-- Permanent removal of one unpublished draft. Keep film retirement operations
-- addressable even after the post and all its editable history are gone.
begin;
set local lock_timeout = '3s';

create table private.anya_deleted_posts (
  id uuid primary key,
  slug text not null unique,
  deleted_at timestamptz not null default now()
);
alter table private.anya_deleted_posts enable row level security;
revoke all on private.anya_deleted_posts from public, anon, authenticated, service_role;

-- Existing homepage links must never resolve to a different post. Check after
-- the unique indexes have serialized any race with a retiring ID or slug.
create function private.anya_prevent_post_reuse()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.anya_deleted_posts where id = new.id or slug = new.slug) then
    raise exception 'Post address is reserved' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke all on function private.anya_prevent_post_reuse() from public, anon, authenticated, service_role;
create trigger anya_prevent_post_reuse after insert or update of id, slug on public.anya_work_posts
  for each row execute function private.anya_prevent_post_reuse();

-- Keep both existing FKs for ordinary operations. A retired operation can
-- reference only a deletion receipt, never a live category or draft payload.
alter table public.anya_work_publications
  add column deleted_post_id uuid references private.anya_deleted_posts(id),
  alter column post_id drop not null,
  alter column category_id drop not null,
  add constraint anya_work_publication_owner check (
    (post_id is not null and category_id is not null and deleted_post_id is null)
    or (post_id is null and category_id is null and deleted_post_id is not null
      and state <> 'preparing' and title = '' and blocks = '[]'::jsonb)
  );
create index anya_work_publications_deleted_idx on public.anya_work_publications(deleted_post_id)
  where deleted_post_id is not null;

create function public.anya_work_delete_post(p_id uuid, p_revision integer, p_slug text)
returns uuid language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $$
declare p public.anya_work_posts;
begin
  -- Match the lock order in save, publication and category replacement.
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
    set post_id = null, deleted_post_id = p.id, category_id = null, title = '', blocks = '[]'::jsonb
    where post_id = p.id;
  delete from public.anya_work_post_history where post_id = p.id;
  delete from public.anya_work_posts where id = p.id;
  return p.id;
end;
$$;
revoke delete on public.anya_work_posts from service_role;
revoke all on function public.anya_work_delete_post(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.anya_work_delete_post(uuid, integer, text) to service_role;
commit;
