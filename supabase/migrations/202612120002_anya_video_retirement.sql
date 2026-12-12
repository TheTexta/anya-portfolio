-- Local, additive Anya-only retry state. Apply separately with owner approval.
-- No content, memberships, published snapshots, or immutable references change.
begin;

alter table public.anya_work_video_refs
  add column retirement_attempts integer not null default 0 check (retirement_attempts >= 0),
  add column retirement_last_attempt_at timestamptz,
  add column retirement_next_attempt_at timestamptz not null default now(),
  add column retirement_claim uuid;

create index anya_work_video_refs_retirement_due_idx
  on public.anya_work_video_refs(retirement_next_attempt_at, operation_id, video_id)
  where not desired and not synced;
create index anya_work_publications_expired_idx
  on public.anya_work_publications(lease_until, post_id) where state = 'preparing';

-- One batch: expire at most six abandoned operations, then claim at most six
-- retired refs. Row locks skip concurrent callers; the claim token fences late
-- acknowledgements. Recording the retry time BEFORE I/O also recovers crashes.
create function public.anya_work_claim_video_retirements(p_claim uuid)
returns table(operation_id uuid, video_id text, reference text)
language plpgsql security definer set search_path = '' set lock_timeout = '1s' as $$
declare p record; o record;
begin
  if p_claim is null then raise exception 'Claim required' using errcode = '22023'; end if;
  for p in
    select posts.id from public.anya_work_posts posts
    join public.anya_work_publications publications on publications.post_id = posts.id
    where publications.state = 'preparing' and publications.lease_until < now()
    order by posts.id limit 6 for update of posts skip locked
  loop
    for o in select id from public.anya_work_publications
      where post_id = p.id and state = 'preparing' and lease_until < now()
    loop
      perform public.anya_work_abort_publication(o.id);
    end loop;
  end loop;

  return query
    with candidates as (
      select refs.operation_id, refs.video_id from public.anya_work_video_refs refs
      where not refs.desired and not refs.synced and refs.retirement_next_attempt_at <= now()
      order by refs.retirement_next_attempt_at, refs.operation_id, refs.video_id
      limit 6 for update skip locked
    )
    update public.anya_work_video_refs refs set
      retirement_claim = p_claim,
      retirement_last_attempt_at = now(),
      retirement_attempts = least(refs.retirement_attempts::bigint + 1, 2147483647)::integer,
      -- 2, 4, 8, 16, 32, then 60 minutes; never abandon a failing reference.
      retirement_next_attempt_at = now() + least(interval '1 hour',
        interval '2 minutes' * power(2, least(refs.retirement_attempts, 5)))
    from candidates
    where refs.operation_id = candidates.operation_id and refs.video_id = candidates.video_id
    returning refs.operation_id, refs.video_id, refs.reference;
end;
$$;

create function public.anya_work_finish_video_retirement(
  p_operation uuid, p_video text, p_claim uuid, p_synced boolean
)
returns boolean language plpgsql security definer set search_path = '' set lock_timeout = '1s' as $$
begin
  update public.anya_work_video_refs set synced = p_synced, retirement_claim = null
    where operation_id = p_operation and video_id = p_video and retirement_claim = p_claim
      and not desired and not synced;
  return found;
end;
$$;

create function public.anya_work_video_retirement_pending()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.anya_work_video_refs where not desired and not synced)
    or exists (select 1 from public.anya_work_publications where state = 'preparing' and lease_until < now());
$$;

revoke all on function public.anya_work_claim_video_retirements(uuid),
  public.anya_work_finish_video_retirement(uuid, text, uuid, boolean),
  public.anya_work_video_retirement_pending() from public, anon, authenticated;
grant execute on function public.anya_work_claim_video_retirements(uuid),
  public.anya_work_finish_video_retirement(uuid, text, uuid, boolean),
  public.anya_work_video_retirement_pending() to service_role;

commit;
