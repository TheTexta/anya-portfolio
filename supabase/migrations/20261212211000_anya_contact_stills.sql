-- Validate stills under the existing homepage publication lock, including direct RPCs.
create function private.anya_check_contact_stills()
returns trigger language plpgsql set search_path = ''
as $$
declare
  stills jsonb := new.document->'contactStills';
  item jsonb;
  asset_id uuid;
  seen uuid[] := '{}';
begin
  if stills is null then
    -- Older clients omit this setting. An explicit [] restores the film frames.
    if old.document ? 'contactStills' then
      new.document := jsonb_set(new.document, '{contactStills}', old.document->'contactStills');
    end if;
    return new;
  end if;
  if jsonb_typeof(stills) <> 'array' or jsonb_array_length(stills) > 40 then
    raise exception 'Invalid contact stills' using errcode = '22023';
  end if;
  for item in select value from jsonb_array_elements(stills) loop
    if jsonb_typeof(item) <> 'string' or (item #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Invalid contact still' using errcode = '22023';
    end if;
    asset_id := (item #>> '{}')::uuid;
    if asset_id = any(seen) or not exists (
      select 1 from public.anya_portfolio_assets where id = asset_id and status = 'published'
    ) then
      raise exception 'Duplicate or unpublished contact still' using errcode = '22023';
    end if;
    seen := array_append(seen, asset_id);
  end loop;
  return new;
end;
$$;
revoke all on function private.anya_check_contact_stills() from public, anon, authenticated;

create trigger anya_check_contact_stills before update of document on public.anya_portfolio_content
for each row execute function private.anya_check_contact_stills();
