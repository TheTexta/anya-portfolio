-- Keep contact details under the existing homepage revision lock, including
-- publishes from older clients and direct calls to anya_publish_portfolio.
create function private.anya_check_contact()
returns trigger language plpgsql set search_path = ''
as $$
declare
  contact jsonb := new.document->'contact';
begin
  if contact is null then
    if old.document ? 'contact' then
      new.document := jsonb_set(new.document, '{contact}', old.document->'contact');
    end if;
    return new;
  end if;
  if jsonb_typeof(contact) <> 'object'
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
  return new;
end;
$$;
revoke all on function private.anya_check_contact() from public, anon, authenticated;

create trigger anya_check_contact before update of document on public.anya_portfolio_content
for each row execute function private.anya_check_contact();
