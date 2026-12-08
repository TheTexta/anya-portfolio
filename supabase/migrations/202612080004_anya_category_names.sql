begin;

-- Replaces only the category writer; its signature, owner and grants are retained.
create or replace function public.anya_work_set_categories(p_categories jsonb, p_revision integer, p_replacements jsonb default '{}'::jsonb)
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
  -- Free only names claimed by a different incoming ID (swaps and removals).
  -- Case-only edits keep their own unique slot; unchanged rows need no rewrite.
  update public.anya_work_categories existing set name = 'temporary-' || gen_random_uuid()::text
  where exists (
    select 1 from jsonb_array_elements(p_categories) incoming
    where (incoming->>'id')::uuid <> existing.id
      and lower(btrim(incoming->>'name')) = lower(btrim(existing.name))
  );
  for c in select value from jsonb_array_elements(p_categories) loop
    if jsonb_typeof(c->'name') is distinct from 'string' or public.anya_text_length(c->>'name') > 100
      or not public.anya_has_text(c->>'name') or not public.anya_safe_text(c->>'name') then
      raise exception 'Invalid category' using errcode = '22023';
    end if;
    if (c->>'id')::uuid = any(ids) then raise exception 'Duplicate category' using errcode = '22023'; end if;
    ids := array_append(ids, (c->>'id')::uuid);
    insert into public.anya_work_categories as existing(id, name, position) values ((c->>'id')::uuid, btrim(c->>'name'), n)
      on conflict (id) do update set name = excluded.name, position = excluded.position
      where (existing.name, existing.position) is distinct from (excluded.name, excluded.position);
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
  -- Use publication's lock order and keep draft and published snapshots independent.
  for locked_post in select id from public.anya_work_posts where category_id = any(touched)
      or id in (select post_id from public.anya_work_published_posts where category_id = any(touched))
      order by id for update loop
    affected := array_append(affected, locked_post.id);
  end loop;
  if exists (select 1 from public.anya_work_publications where state = 'preparing'
      and (category_id = any(touched) or post_id = any(affected))) then
    raise exception 'Publication in progress; retry shortly' using errcode = '55P03';
  end if;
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
  update public.anya_work_publications o set category_id = coalesce((p_replacements->>o.category_id::text)::uuid, p.category_id)
    from public.anya_work_posts p where o.post_id = p.id and o.state <> 'preparing'
      and not (o.category_id = any(ids));
  delete from public.anya_work_categories where not (id = any(ids));
  update public.anya_work_settings set category_revision = category_revision + 1 where id = true;
end;
$$;

commit;
