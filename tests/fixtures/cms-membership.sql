create table private.cms_memberships (
  project text not null,
  user_id uuid references auth.users(id),
  state text not null check (state in ('active', 'revoked')),
  primary key (project, user_id)
);
alter table private.cms_memberships enable row level security;
alter table private.cms_memberships force row level security;
revoke all on private.cms_memberships from public, anon, authenticated, service_role;

create function private.cms_has_access(p_project text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.cms_memberships
    where project = p_project and user_id = auth.uid() and state = 'active'
  );
$$;
revoke all on function private.cms_has_access(text) from public;

create or replace function public.anya_is_editor() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.cms_has_access('anya');
$$;
