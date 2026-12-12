-- The existing homepage RPC holds the revision lock. Validate its optional
-- slots here too, including when an editor calls the RPC directly.
create function private.anya_check_case_studies()
returns trigger language plpgsql set search_path = ''
as $$
declare
  slots jsonb := new.document->'caseStudies';
  slot jsonb;
  selected_slug text;
  seen text[] := '{}';
begin
  if slots is null then
    -- Older clients publish only the biography. Explicit null slugs clear slots.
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
       or not public.anya_has_text(slot->>'label')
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
    -- Previously selected projects can be withdrawn without blocking edits.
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
revoke all on function private.anya_check_case_studies() from public, anon, authenticated;

create trigger anya_check_case_studies before update of document on public.anya_portfolio_content
for each row execute function private.anya_check_case_studies();
