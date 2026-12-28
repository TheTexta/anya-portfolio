# Unattended film retirement

**Local implementation only — not deployed, configured or scheduled.** Every
production migration, secret configuration, app deployment and timer installation
requires separate owner approval. This runbook is not that approval.

## Scope and safety

`POST /api/internal/video-retirements` releases only journalled, immutable
`desired=false, synced=false` film references. It never creates or publishes a
post/film, removes an original, or changes editor membership. Public snapshots
are still committed only by the editor's explicit Publish/Unpublish action.
Expired, abandoned publication attempts are aborted, never completed.

After the [committed delivery cutover](work-publishing.md#committed-film-delivery-verify-023),
the API checks a live placement and its exact service reference on each
public film request. The queue still retires unused references. A delayed
retirement alone cannot grant access. A film shared by another published
project can remain available. Already authorised responses can finish.

The endpoint uses a **separate server-only** `ANYA_VIDEO_RECONCILE_SECRET`, not an
editor session, Supabase key or film API token. It accepts exactly
`Authorization: Bearer <secret>` on an empty POST, with no query parameters.
Cookies, URL tokens, JSON options, row IDs and arbitrary references are not
accepted as authority or inputs. GET/HEAD/other methods return 405 without work.
There is no CORS grant or same-origin cookie exemption for editor routes: those
retain their existing membership and Origin checks. This credential cannot
publish, upload, read private drafts or authorize the admin reconciliation route.

With no valid secret configured the endpoint returns 503 and performs no I/O.
The secret must be **32 cryptographically random bytes encoded as 64 lowercase
hex characters** (generate through an approved secret manager, e.g. equivalent to
`openssl rand -hex 32`). Format checking is not proof of entropy; never use a
repeated/test value. Store only on the app server and private management host.
Never prefix it `PUBLIC_`, place it in browser code, a cron URL, command-line
header arguments, Git, screenshots or chat. Rotate on suspected disclosure.

Retirement deliberately remains available with `CMS_ENABLED` and/or
`ANYA_PUBLISHING_ENABLED` off, provided its secret and server credentials remain
configured. Turning the editor off is not film withdrawal. Removing the scheduler
secret disables unattended calls; editor-triggered recovery remains unchanged.

## Durable queue and limits

Apply the additive local migration
`supabase/migrations/202612120002_anya_video_retirement.sql` **before** deploying
this app version. It requires the existing CMS and Work migrations; do not replay
those migrations. It adds retry columns/indexes and three service-role-only RPCs.
It preserves existing refs, RLS, table grants, memberships, drafts and snapshots.
No pg_cron, extension, paid Vercel Cron, queue service or new package is required.

Each call:

1. Expires at most six abandoned publication operations, respecting the existing
   post-lock order; locked posts are skipped.
2. Atomically claims at most six due retirement rows, ordered by retry time and
   stable IDs, skipping locked rows. Only `desired=false, synced=false` is eligible.
3. Sends at most six concurrent, idempotent film `/unpublish` requests, each
   containing only that generation's existing reference.
4. Acknowledges with the claim token and immutable row key. A stale worker cannot
   acknowledge a newer claim or a live generation.

A successful film response must echo the **exact video ID and reference** before
the row is marked synced. Missing/mismatched acknowledgements remain pending.
`referenceCount > 0` and a still-published film are valid: other references may
remain, and this reconciler must not revoke those.

Claiming records the attempt **before remote I/O**, with delays of 2, 4, 8, 16,
32, then 60 minutes, capped thereafter. Failures are never silently abandoned.
Moving the due time prevents a permanently failing first batch starving later
rows. Editor visits/manual reconciliation respect the same backoff; there is no
unauthenticated force/reset option.

If a process dies, a remote response is ambiguous, or a DB acknowledgement is
lost, the exact reference becomes eligible after its recorded retry time. Remote
404 is conservatively treated as failure, not proof of revocation. Neither
upstream error text nor reference IDs, film URLs, content or tokens are stored in
retry diagnostics or logged by this implementation.

After authentication, the endpoint verifies an actually zero-byte body, including
Astro Node's empty stream. It allows empty chunks but caps the read at one second
and 64 chunks; any nonzero byte, unfinished stream or read error is rejected
before database access. It never waits for an uncooperative cancellation hook.
The subsequent work has a 25-second I/O deadline, four seconds per database
request and 15 seconds per film request. RPC row-lock waits are limited to one
second. There is no drain-until-empty loop or immediate retry inside a call.
Verify the deployed function's time allowance supports this budget; an earlier
platform termination leaves durable claims for the next call, not a lost queue.

## Responses and monitoring

Responses are private/no-store. Successful runs return only aggregate values:

```json
{"attempted":6,"retired":6,"failed":0,"mediaCleanupPending":true}
```

- `200`: this batch had no failed retirements. Pending may still be true because
  more rows are queued/backing off, another caller holds claims, or abandoned
  operations remain. An empty, fully drained queue returns zero counts and false.
- `503` with counts: at least one remote request/acknowledgement failed. Retained
  rows remain pending and retry later.
- `503` with a fixed generic error: configuration, database or deadline failure.
  A response can be lost after work committed; do not reset journal rows.
- `401`: wrong/missing dedicated header. `400`: nonempty/unfinished body or query supplied.
  `405`: wrong method; `Allow: POST`.

Monitor timer health **and** the redacted HTTP response, not merely an HTTP 200.
Alert on missed runs, repeated 401/503, or pending=true that does not clear after
the service recovers and a full one-hour backoff cycle. A single successful run
does not prove that all public film grants have been withdrawn.

For separately approved read-only DB diagnosis, aggregate the pending rows; do
not export private journal rows into logs/tickets:

```sql
select count(*) as pending,
  count(*) filter (where retirement_next_attempt_at <= now()) as due,
  max(retirement_attempts) as maximum_attempts,
  min(retirement_last_attempt_at) as earliest_last_attempt
from public.anya_work_video_refs
where not desired and not synced;
```

Investigate persistent failures through the project-scoped service's protected
operational tools. Do not delete originals, drop refs, set synced=true by hand,
remove all refs for a shared film, or automatically republish as compensation.

## External timer template — private management host

Use the existing approved private management host, not a new public service.
No host connection or installation was performed for this implementation.
Verify host access, systemd/Python 3 support and outbound HTTPS first; do not change
Tailscale routing, firewalls or public exposure to make it reachable.

After explicit approval, an operator can install:

- The reviewed `scripts/video-retirement-request.py` as root-owned, non-writable
  `/usr/local/libexec/anya-video-retirement-request.py`.
- A root-owned mode-0600 `/etc/anya-video-retirement/token` containing only the
  dedicated 64-character secret and an optional trailing newline.

The Python-standard-library wrapper sends an empty POST only to its pinned
canonical HTTPS hostname/path. It does **not follow redirects**, retries nothing,
and accepts **only HTTP 200 with the exact four aggregate fields**: integer
counts within the six-row limit, retired=attempted, failed=0 and a boolean
mediaCleanupPending. It bounds JSON to 2 KiB. Only this validated aggregate is
printed. Every redirect, non-200, unexpected body/content type, credential problem
or exception produces a fixed redacted failure line and nonzero exit status;
arbitrary bodies, Location headers and raw exceptions never reach the journal.

Verify the pinned canonical hostname before installation. Do not replace the
wrapper with `curl --fail-with-body`: that flag does not reject 3xx responses or
validate JSON, and printing an arbitrary response can disclose private data.
Do not follow redirects, enable HTTP debugging/shell xtrace, or copy production
secrets into local/preview environments. The secret is in a systemd credential,
not a process argument or cron URL. Verify `LoadCredential` and `/usr/bin/python3`
support before installation. Socket operations time out after 35 seconds; the
oneshot's 40-second limit is the outer process deadline.

`anya-video-retirement.service`:

```ini
[Unit]
Description=Anya film reference retirement (one bounded batch)
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
DynamicUser=yes
LoadCredential=token:/etc/anya-video-retirement/token
ExecStart=/usr/bin/python3 -B /usr/local/libexec/anya-video-retirement-request.py
TimeoutStartSec=40
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
StandardOutput=journal
StandardError=journal
```

`anya-video-retirement.timer`:

```ini
[Unit]
Description=Retry Anya film retirements without editor visits

[Timer]
OnBootSec=2min
OnUnitInactiveSec=2min
RandomizedDelaySec=15s
AccuracySec=10s
Unit=anya-video-retirement.service

[Install]
WantedBy=timers.target
```

Systemd serializes this oneshot; do not add background shell jobs or a second
timer. Durable claims also isolate overlapping authenticated calls. The timer
resumes after host boot; it does not replay every missed interval. No automatic
HTTP retry is needed: the next timer activation handles failures with DB backoff.
Restrict access/retention for the journal even though responses contain counts
or fixed generic errors only.

## Approved activation and rollback checklist

1. Back up and verify the Anya schema/journal. Review/apply **only** the new
   migration through the owning migration ledger, then reload PostgREST's schema.
   Verify RPC execution is denied to anonymous and authenticated roles and
   allowed only to the site server's service role.
2. Deploy the migration-compatible app with the scheduler secret **unset**.
   Confirm editor workflows and public snapshots are unchanged. Ensure other
   environments have no scheduler secret or production mutation credentials.
3. With separate approval, configure the dedicated high-entropy server secret
   alongside the existing `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
   `ANYA_VIDEO_API_URL` and Anya-only `ANYA_VIDEO_API_TOKEN`. Do not reuse secrets.
4. In an approved isolated environment, test one retired ref, a live generation
   of the same film, service outage/recovery, overlapping calls and a lost
   response. Verify the live grant survives and the retired grant converges.
   Then perform only the specifically approved production acceptance; never
   manufacture a public post/film as an unattended health check.
5. Install/validate the credential file, oneshot and timer on the private host,
   then enable it **only after explicit approval**. Confirm actual runs, redacted
   diagnostics, monitoring/alerts, and post-outage draining without editor visits.

To pause unattended work, stop/disable the timer and remove the app's dedicated
secret through the approved configuration/deployment process. Keep the journal,
new columns/functions and originals. For app rollback, the old app can coexist
with the additive schema (its visit-triggered retries do not respect new backoff).
Do not drop the migration or restore an old DB over newer publication history.
Disabling CMS/publishing alone neither stops this endpoint nor revokes film grants.

## Local evidence and remaining gates

`tests/video-retirement.test.ts` applies the real additive migration to a PGlite
database with an existing backlog. It covers access grants, six-row limits,
permanent-failure fairness, backoff/cap, crash recovery, stale acknowledgements,
immutable refs, live-generation exclusion and bounded expired-attempt recovery.
PGlite simulates overlapping committed leases, not multi-connection PostgreSQL
row-lock contention.

`tests/video-retirement-api.test.ts` uses synthetic credentials and intercepted
fetches only: fail-closed authentication, input/method restrictions, independent
feature gates, adapter-shaped empty streams/chunks, pending reads, redaction,
retryable outages and lost DB responses. `tests/video-retirement-request.test.ts`
runs the wrapper's isolated Python 3 standard-library tests, including redirect,
invalid aggregate, oversized body and exception redaction checks; it makes no
network requests and uses only a synthetic temporary credential.
`tests/publishing-operations.test.ts` retains ambiguous publication/commit and
newer-generation protection coverage with the shared retry state.
The loopback HTTP test exercises the real Astro Node adapter with an authenticated
zero-byte POST and a successful fixture-backed 200, and checks that a
scheduler-style header cannot authorize existing editor routes.

These local checks do not prove deployment configuration, real timer execution,
real lock contention, service idempotency, production revocation or cross-service
availability. Those remain separately approved acceptance gates. Nothing here
installs a timer, configures a secret, applies a remote migration or enables
automatic publication.
