# Homepage editor

## Scope and status

`/admin` is an invitation-only editor for Biography, Selected work, Contact,
Résumé, and Project categories. See the [CMS requirements](cms-requirements.md).
It keeps Astro, vanilla TypeScript, Tailwind utilities, and the public design.
ProseMirror supplies selection, text editing, and paragraph undo/redo; there is no
frontend framework or arbitrary-HTML/page-builder capability.

**The Anya-only database migration, approved existing-account grant, production
environment, and published-only R2 delivery were configured with owner approval
on 2026-11-09.** Application deployment acceptance is recorded below.
`CMS_ENABLED` defaults to false. In that state the public site renders the original
paragraph from `src/lib/cms/default-content.ts`; `/admin` reports incomplete setup
and disables sign-in. That fallback is not a backup of later CMS edits.

## Bundled content and editor model

The original TVM, Post-Credits and McGill Wine Society phrases link to the newest
published TVM, film and social projects respectively. The original link IDs and
URLs identify these automatic choices. The public introduction renders plain
text if a category is empty or a chosen project is withdrawn. Republication
restores the link. Biography links have no hover or focus previews.
No third-party embeds are loaded. See [image attribution](../src/assets/SOURCES.md)
and the [public layout specification](../DESIGN.md#layout).

The ProseMirror document owns link details as mark attributes.
`src/lib/cms/editor.ts` converts that document to publishable content, including
after undo/redo; there is no separate mutable link registry.

## Editing

The [shared workspace integration](./shared-workspace.md) covers admin navigation,
appearance, post media/review/history tools and the optional server-only
`CMS_ACCESS_MODE=shadow` comparison. Both modes use the installed
`anya_is_editor()` adapter and Anya's row-level security policies.

- In **Biography**, select words and choose **Add link**. Choose a published
  project, the newest project in a category, or a custom URL. Automatic links
  follow publication changes. **Unlink** keeps the words. Undo and redo apply
  to text and links. Older preview metadata and Contact stills remain stored.
- Paste imports plain text, with line breaks replaced by spaces. One paragraph,
  at most 20,000 UTF-16 code units, 50 links, and 500 text runs is supported. Text
  limits consistently use browser/JavaScript UTF-16 units in the database as well.
- Use complete HTTP or HTTPS links without embedded credentials.
  The editor checks the 2,048-character limit again after encoding the URL.
  Direct homepage writes must include the path (use `/` for a bare host)
  and percent-encode characters that browsers escape. Check older stored
  destinations for compatibility before rollout. History stays private.
- With work publishing enabled, **Homepage → Selected work** offers three ordered
  slots. Leave a label blank to follow its publishing category, or enter up to
  40 characters. Choose a different published
  project for each, or **Not featured** to leave it empty. **Publish changes** at
  the top opens a review of all changed homepage sections. Check the effective
  destination of each biography link. The review flags unavailable projects,
  removed links and automatic choices from the current catalogue. Paragraph undo/redo
  only affects the paragraph. See [project publishing](./work-publishing.md#case-studies)
  for how previews follow published changes.
- **Homepage → Contact** edits the closing paragraph (up to 600 characters),
  email address and HTTPS LinkedIn URL. Use the words “email” and “LinkedIn”
  in the text to place those links. The preview underlines linked words as you
  type. Both links are required. Aim for 100 to 200 characters. For custom
  copy, include “résumé” before publishing a PDF. Only the original paragraph
  adapts automatically. Use **Publish changes** to publish Contact with the
  rest of the homepage.
- Edits autosave privately. Check the save status before leaving. Preview the draft at
  desktop and phone widths. History lists 20 revisions per page. Select a
  revision to load its contents. If a revision cannot be read, choose another.
  If the newest revision cannot be read, open **History** from the loading
  error and select an earlier revision. Restoring creates a private draft
  only if the latest revision is unchanged. The database checks Contact,
  featured projects and retained stills on both save and restore.
  Review the changed sections before publishing. Cancel to keep editing.
  If the published catalogue changes during review, reopen the review to
  check which projects will appear and which project will lead Selected work.
  If a save conflicts or remains unconfirmed, preserve your recovery copy
  and compare the latest saved draft before proceeding. The recovery copy
  keeps Contact wording from a disputed PDF review separate from the local draft.
- Follow [résumé publication](work-publishing.md#editing) for joint Contact
  and PDF publication, replacement, and withdrawal.
- On session expiry, keep the editing tab open, sign in in another tab at the
  same origin, then retry. Sign-out only ends this browser's session, not sessions
  for other sites using the shared identity provider.

## Storage and authorization

The site-specific migration is
`supabase/migrations/202611090001_anya_portfolio_cms.sql`. It creates:

- `private.anya_portfolio_editors`: the original editor list, retained for
  rollback. The installed adapter checks active Anya membership in the shared CMS.
- `public.anya_portfolio_content`: one published structured JSON document,
  revision, and publication timestamp. Anonymous/authenticated readers can select
  only the public content columns; direct writes are not granted.
- `public.anya_publish_portfolio`: the original authenticated publication
  function. The pending homepage migration limits it to an identical repeat
  of the live document at the current revision with no conflicting draft.
  A changed legacy `/api/admin/content` submission must be reviewed in Homepage.
  The new editor publishes with `anya_homepage_publish_reviewed`.
- `public.anya_portfolio_assets`: server-managed upload validation/availability
  records. Neither anonymous nor authenticated clients can forge image attestations.

RLS and narrow grants protect the tables. Uploads and the publication review
snapshot use the server-only Supabase service-role key after the server verifies
site membership. Homepage publication runs with the signed-in user's JWT. The key grants
broad privileges on the shared Supabase instance, so restrict it to server
environments and keep it out of logs, browser bundles, screenshots, and commits.
No shared cross-project membership migration is introduced by this feature.

### International biography domains

The server parses each new link with the URL API. If the signed-in save
returns `PT428`, the transaction has stopped before writing a draft. The
server sends only the parsed international hostnames to the service-only
`anya_homepage_attest_hosts` function. It stores exact ASCII names in
`private.anya_homepage_idn_hosts`. A subdomain needs its own entry.
This check establishes that the name parses. It does not check ownership,
reachability or the contents of the destination.

The editor retries that save once with the same revision and user session.
An intervening save or revocation still blocks it. CMS-only sites need
`SUPABASE_SERVICE_ROLE_KEY` for a new international name. Ordinary links and
previously validated names continue to work without the key.
If validation fails, change the link or choose **Save draft** to retry.
Other edits stay in the editor. If the save itself loses its response,
check the latest saved version before continuing.

Before activation, with writes paused, export the biography link addresses
from the live document and any retained revisions to private local storage.
Use one JSON object per line, with a single `href` field. Compare the source
count with the diagnostic count. For an empty inventory, confirm that the
source really contains no links.

```sh
node --import tsx scripts/check-homepage-links.mjs < links.jsonl > hosts.json
```

Stop on any error. Review invalid or noncanonical rows with the owner before
changing stored destinations. After the approved migration and before opening
the editor, pass the validated names from `hosts.json` as `p_hosts` in batches
of 1–50 to `anya_homepage_attest_hosts` from the trusted server. Skip an empty
list. Check the live document and restore a representative copy in staging.
Keep the export and host inventory private. Retain the table on rollback.

Session cookies are HTTP-only, SameSite=Lax, and Secure in production. The server
validates users through Supabase Auth and rechecks site membership for every
protected request. State-changing requests require an exact configured Origin;
only the first authenticated read can initialise private history from the public
record. Admin pages/responses are private/no-store, noindex,
non-frameable, and use no arbitrary user-authored HTML. The public page never
uses an administrator's session or cookies for its content read.

## Contact details

`supabase/migrations/20261213230000_anya_contact.sql` adds validation for the
optional `contact` object under the existing homepage revision lock. Apply it
after the homepage CMS migration. It preserves contact details omitted by older
clients, including on app rollback. No backfill is needed: a live document
without `contact` uses the original paragraph and destinations. An outage
snapshot contains only biography prose, so Contact shows an availability message.

**Production, 2026-12-13:** Applied `20261213230000_anya_contact.sql` with its
ledger entry. The recorded SQL digest matched the source. The trigger is enabled,
RLS remains enabled, and neither anonymous nor authenticated clients can call the
trigger function. The published document checksum and revision 2 were unchanged.
Do not replay this migration.

The separate `20261227000100_anya_contact_links.sql` checks visible links
on new writes. See [release order](work-publishing.md#project-details-and-release-order).

## Image lifecycle

Contact stills use the same lifecycle as biography previews. Migration
`supabase/migrations/20261212211000_anya_contact_stills.sql` requires the
homepage CMS migration. It checks that the optional
`contactStills` array contains at most 40 distinct published asset IDs under the
homepage revision lock. Omitted keys retain the previous set for older clients;
`[]` explicitly clears it. Leave the trigger in place on an application rollback.
Verify that the editor preserves previously registered files on save, restore
and publication. The retired controls cannot add or promote new assets.

**Production, 2026-12-12:** Applied `202612120001_anya_case_studies.sql` and
`20261212211000_anya_contact_stills.sql` in one transaction with their ledger
entries and a PostgREST reload notification. Both source SHA-256 hashes matched
the recorded SQL. Both triggers are enabled; RLS remains enabled and neither
function is callable by anonymous or authenticated clients. The homepage
document checksum, revision 1 and all three selections were preserved. There
was no custom still set at migration time. Do not replay either migration.

Use two **Anya-only**, private R2 buckets and credentials scoped to those buckets.
The approved production buckets are `anya-portfolio-staging` and `anya-portfolio`.
Both use the default jurisdiction and ENAM location. Do not reuse another site's
buckets or keys.

The following legacy upload endpoints remain available to authorised clients:

1. An authorised request creates a pending asset and a 120-second signed PUT to
   the private staging bucket at `incoming/<uuid>`. The browser sends directly to
   R2, avoiding Vercel's function-request body limit.
2. The authenticated finalizer bounds the actual bytes, decodes the image, checks
   dimensions/format/animation, strips metadata, and re-encodes to WebP at a maximum
   1024×1024 inside fit. It records dimensions and SHA-256 for the distinct private
   `ready/<uuid>.webp` object. Reusing the original signed PUT cannot alter this
   validated output.
3. `/api/admin/uploads/<uuid>` GET is an authenticated, no-store staging preview.
   Staging is never publicly bound or served. Replacement failure retains the
   previous selection.
4. Both homepage publication paths require already published image references.
   The new flow leaves private ready objects in staging. A failed publication
   cannot promote an image.
5. Existing `previews/<uuid>.webp` URLs remain immutable under
   `R2_PUBLIC_BASE_URL`. Public delivery must serve only the published bucket.

No automated deletions or bucket lifecycle rules are installed. Originals,
validated staging images, replaced images, and failed/unreferenced uploads are
retained. Cleanup and deletion require a separate inventory and owner approval.
The separate [Media workspace](media-library.md#media-workspace) adds explicit
removal for verified unused private files only, subject to its own rollout gates.

## Setup and activation gates (owner approval required)

### Database initialization completed — 2026-11-09

- Applied `202611090001_anya_portfolio_cms.sql` and granted the owner-approved
  existing Auth account access to Anya only. The shared account, its password,
  metadata, and other sites' memberships were not changed. Account identifiers
  are deliberately not recorded in this public repository.
- Recorded version `202611090001`, name `anya_portfolio_cms`, and the exact source
  in the existing `supabase_migrations.schema_migrations` ledger. The migration,
  grant, ledger entry, and PostgREST schema-reload notification committed in one
  transaction. Do not replay the non-idempotent migration against this instance.
- Applied source SHA-256:
  `0c08fc4d61aaaa55661e27768064e415295c3accbb8cd65906afa69eb44d0107`.
- Production's existing `private` schema and migration ledger are owned by
  `supabase_admin`. Apply through that authorized migration owner; do not broaden
  `private` schema permissions for the ordinary `postgres` role. The initial
  restricted-role attempt rolled back fully before the owner-role application.
- Read-only live checks confirmed one editor, one valid seeded paragraph at
  revision 0, no uploaded assets, and RLS enabled on all three Anya tables.
  Authenticated-role checks returned true for the approved editor and false for
  an ungranted identity. Anonymous publish/editor RPC access, direct authenticated
  content writes, private membership reads, and asset writes were denied.
- The isolated migration/RLS regression test passed before application. No real
  password login, browser editing, image upload, or deployed-site acceptance was
  attempted. Environment/R2 configuration and deployment remain separate gates.

### Activation procedure

1. Confirm the final Vercel project/origin, account(s), and approved migration.
   Back up any existing Anya CMS data before modifying an already-installed schema.
   The new migration touches only its named Anya objects; do not replay other
   sites' migrations or change shared Auth settings.
2. For a new instance, apply the migration once through the approved Supabase
   migration process. On the shared production instance, this step is already
   complete; verify the ledger rather than replaying the file.
   Confirm the [Anya membership adapter](shared-workspace.md#server-only-access-comparison)
   before enabling writes. Use the CMS operator workflow to grant or revoke
   access for the verified account on Anya. Leave the rollback list untouched.
   Keep account credentials out of source and agent messages.
3. Copy `.env.example` to an ignored local environment file. Configure
   `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and exact `SITE_URL` (the actual development
   origin locally; the canonical HTTPS origin in production). Set
   `CMS_ENABLED=true` only once the schema/grant checks pass. Confirm Supabase Auth
   login rate limits; add site-scoped login abuse protection in Vercel if needed,
   without altering other projects' shared Auth policies.
4. Provision the two private R2 buckets, disable public r2.dev access, issue an
   Anya-scoped credential, and configure the server-only R2 variables and
   `SUPABASE_SERVICE_ROLE_KEY`. The app refuses identical staging/published bucket
   names. Do not expose any of these values through PUBLIC_* variables.
5. Configure staging CORS for the exact approved app origin(s), method PUT, and
   request header Content-Type. Never enable public staging delivery. Signed
   URLs expire in 120 seconds; retry a failed transfer rather than retaining URLs.
6. Set up and verify an Anya-only published image prefix. If using the shared
   `images.dextery.dev/anya-portfolio` delivery target, all Worker/configuration
   work belongs to `../dextery-infrastructure`, requires separate approval, and
   must include existing-project regression checks. Bind **only** the published
   bucket; restrict to the intended `previews/<uuid>.webp` keys. No Worker changes
   are included here. Set `R2_PUBLIC_BASE_URL` to that verified HTTPS prefix.
7. Deploy only after approval. Verify signed-out denial, approved/non-approved
   users, text publication, two-tab conflicts, real browser upload/CORS,
   authenticated staging preview, public byte delivery, and anonymous staging
   denial. Retain rollback data and do not delete existing media.

### Production configuration and media release — 2026-11-09

- Vercel project: `anya-portfolio` (`prj_cHvnMuC8ClBIotR2gQCs9cuiFSO6`) in
  `thetextas-projects`. Canonical origin and `SITE_URL`:
  `https://anya-portfolio-liard.vercel.app`. Node 22 matches the tested local
  runtime; production is public while preview deployments retain Vercel protection.
- All eleven variables in `.env.example` are configured for **production only**.
  The two Supabase credentials and two R2 credential values are sensitive/server-only.
  Local development and unconfigured previews retain the disabled CMS fallback.
- The R2 account-owned production credential is restricted to object read/write
  on these two Anya buckets. Standard AWS SDK checks returned 200 for each Anya
  bucket and 403 AccessDenied for an unrelated existing bucket. No broad account
  bucket-management permission was granted.
- Both buckets have public r2.dev access disabled and no bucket custom domains.
  Staging CORS allows only PUT and Content-Type from the exact production origin;
  signed PUT and browser-style preflight passed (200/204) with SHA-256 read-back.
- Published delivery is live under `https://images.dextery.dev/anya-portfolio`
  and `https://media.dextery.dev/anya-portfolio`. Shared Worker version
  `1db6124b-5844-48c0-a2e6-c06ea1821a30` serves 100%; prior version
  `05101250-19be-4f94-833a-4fdfa2f1db53` is retained for rollback. The only added
  zone route is `images.dextery.dev/anya-portfolio/*`; only the published bucket
  is bound. The private infrastructure repository owns this release and its tests.
- One 44-byte 8×8 grey WebP commissioning object is retained at
  `previews/a6a742db-7e2a-4bcd-8efc-7a83b3cc99f8.webp` in published R2, with a
  private copy at `incoming/a6a742db-7e2a-4bcd-8efc-7a83b3cc99f8` in staging.
  These are operator probes, not CMS uploads or paragraph references. No original,
  existing image, paragraph, or publication revision was changed by these checks.
- Both delivery hosts passed original-byte checksum, WebP MIME, HEAD, 304, range,
  transform, and private/noncanonical path-denial checks. Ten existing-project
  original/transform/legacy sample URLs retained identical bytes and ETags across
  the Worker deployment. Detailed evidence is in the private infrastructure repo's
  `docs/anya-portfolio-delivery.md`.
- Temporary verification variables were removed before deployment. The unused
  setup token was revoked with owner confirmation; only the SDK-verified production
  credential is retained. No Supabase/R2 secret values were written to project
  files or Git; any CLI-managed local authentication file remains ignored.
- Live public Supabase SDK reads passed for the seeded content (revision 0) and
  server-only asset metadata (zero rows). Real owner password login, session
  refresh, and authenticated browser publication/upload acceptance remain to be
  performed by the owner; no password was requested or changed and no substitute
  account or production session was created for testing.

### Application release acceptance — 2026-11-09

- Initial application release commit:
  `913e55db964ea85cfedfaa470fd672564b80060f`. Its Git-triggered production deployment
  `dpl_E2vjK1NxPE8mCZMpE3FnDxx7msuf` reached READY and was assigned the canonical
  `https://anya-portfolio-liard.vercel.app` alias. Later documentation-only pushes
  deploy automatically through the same connected GitHub `main` branch.
- Live `/` returned 200 with the unchanged seeded paragraph and working bundled
  previews. Live `/admin` returned 200 with enabled email/password fields, no setup
  error, `Cache-Control: private, no-store`, and `X-Robots-Tag: noindex, nofollow`.
- Anonymous same-origin POSTs to content, upload initialization, and upload
  finalization returned 401. Wrong-origin POSTs returned 403. Anonymous private
  preview GET returned 401. No mutations were performed by these denial checks.
- Headless Chrome confirmed exact visible paragraph copy, loaded keyboard-focus
  preview imagery, Escape dismissal, desktop/mobile rendering, and an enabled
  phone-width sign-in form without overflow. Captures are development-only under
  ignored `.impeccable/review/live-*.png`.
- Release checks passed: Astro diagnostics, 12 unit/isolated database/mocked storage
  tests, seven fixture-backed browser tests, Vercel production build, zero npm-audit
  findings, and the separate 89-test Worker suite plus dry-run. These do not replace
  the real owner-authenticated browser acceptance described above.
- Anya app changes and the isolated Worker delivery change were committed and
  pushed to their respective `main` branches. Unrelated work in the shared
  infrastructure checkout was preserved and was not included in the Worker commit.

Text/link editing and bundled-image selection work without R2 configuration;
uploads are visibly disabled until the image configuration is present. Once
uploaded images are referenced, the service key and R2 configuration are required
for subsequent publish requests as well.

## Rendering, failure, and recovery

The Vercel adapter renders `/`, `/admin`, and API routes on demand. No redeploy is
needed for content edits. The public page is no-store so a successful publication
is visible on the next healthy request; immutable images remain cacheable. Enabling
the CMS introduces a Supabase dependency on public requests. A warm server instance
may use its last successfully read **public biography prose only**, for strictly
less than five minutes, after a transport/backend-5xx failure. It revalidates on
every request. Links, image references, selected projects, contact stills, project
publications/navigation and résumé availability are never retained in that snapshot.
Missing/denied/malformed content invalidates it instead of falling back, and admin
reads remain live-only. Cold starts and expired snapshots return a non-cacheable
503, never the obsolete bundled paragraph. See
[the exact boundary and limitations](local-operations.md#public-outage-fallback).

Before activation, retain a deployment rollback and the seeded JSON. For later
content rollback, export the current content row to secure storage before an
approved replacement. Restoring a homepage revision creates a private draft.
Review that draft before publishing it.
Disabling `CMS_ENABLED` deliberately shows the original source paragraph, **not**
the most recently published CMS document. No existing bundled assets are deleted.

## Local verification

```sh
npm run check
npm test
npm run test:e2e
npm run build
npm audit
```

Unit tests cover content/editor round trips, escaping, origin/body validation,
image normalization, and mocked R2 validation/promotion/read-back failures.
PGlite runs the actual SQL in isolated in-memory Postgres with test Auth roles;
it never connects to the shared Supabase server. Playwright uses a loopback-only
Supabase-shaped fixture and intercepted browser uploads, never production.
It starts an untracked Astro server on port 4322 using `--ignore-lock`, preserving
an existing developer server. Ports 4322/54329 must be free. Chrome is the default;
set `PLAYWRIGHT_CHANNEL=chromium` with a locally installed Playwright Chromium
instead if preferred. Real R2 CORS, deployed Supabase/PostgREST integration, and
public Worker delivery still require the separately approved acceptance run.

The Vercel adapter's transitive `@vercel/routing-utils` path-to-regexp dependency
is overridden to patched 6.3+, and `@vercel/nft` glob to 14.0.4+, to avoid the
upstream pinned vulnerabilities. Recheck these overrides when updating the adapter.
