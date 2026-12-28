-- Both publishers lock the homepage row. The first PDF cannot race a
-- homepage edit that removes its link after the editor's preflight.
create function private.anya_require_contact_links()
returns trigger language plpgsql set search_path = ''
as $$
declare
  message text;
  needs_resume boolean;
  whitespace constant text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
  separators constant text := whitespace || $punct$!"#$%&'()*+,-./:;<=>?[\]^`{|}~«»‘’“”‐‑‒–—―…·，。！？、：；（）$punct$;
  words text[];
begin
  if tg_table_name = 'anya_work_resume' then
    select document #>> '{contact,message}' into strict message
      from public.anya_portfolio_content where id = true for update;
    needs_resume := true;
  else
    message := new.document #>> '{contact,message}';
    needs_resume := exists (select 1 from public.anya_work_resume);
  end if;

  -- The supplied paragraph has its own complete version with the PDF.
  if message is null or btrim(message, whitespace) = 'I’m looking for a job or internship in media and film. Feel free to reach out by email or connect with me on LinkedIn.' then
    return new;
  end if;
  -- Explicit separators match cms/contact.ts even with the C locale.
  message := translate(normalize(message, NFC), 'ABCDEFGHIJKLMNOPQRSTUVWXYZÉ', 'abcdefghijklmnopqrstuvwxyzé');
  words := string_to_array(translate(message, separators, repeat(' ', length(separators))), ' ');
  if not (words @> array['email', 'linkedin']) then
    raise exception 'Include email and LinkedIn in Contact.' using errcode = '23514';
  end if;
  if needs_resume and not ('résumé' = any(words)) then
    raise exception 'Include résumé in Contact before publishing.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.anya_require_contact_links() from public, anon, authenticated;

-- Run after anya_check_contact has restored omitted fields from older clients.
create trigger anya_require_contact_links before update of document on public.anya_portfolio_content
for each row execute function private.anya_require_contact_links();
create trigger anya_require_contact_links before insert or update of asset_id on public.anya_work_resume
for each row execute function private.anya_require_contact_links();
