# Project publishing

See the [CMS requirements](cms-requirements.md) for the project list,
private previews, publication review, and résumé workflow.

The homepage biography continues to use the original [paragraph CMS](./admin-cms.md).
The additional publishing features are gated by `ANYA_PUBLISHING_ENABLED=true`
and `CMS_ENABLED=true`. With work publishing off, the index contains the three
initial categories and no posts. The homepage omits the résumé phrase until a
published PDF is confirmed. Direct visits to `/resume` still explain when no PDF
has been published. Nothing needs production credentials to render the bundled homepage.

## Editing

- **Homepage:** edit the biography and its destinations. Add, rename or reorder
  categories; when removing a category with posts, choose their new category.
  For custom Contact copy, include “email” and “LinkedIn”. Include “résumé”
  when publishing a PDF.
  The supplied paragraph adapts automatically. Review Contact with the first
  PDF. Publishing both leaves unrelated drafts private. Replace a published PDF
  independently. Confirm withdrawal to remove the download and keep the file in
  Media. Review your custom sentence before withdrawal. `/resume`
  serves `Anya-Kasuri-Resume.pdf` directly. Both download routes verify the
  bytes and recheck publication before responding. PDFs and post images can be up
  to 4 MiB; the video picker shows the film service's separate size and format limits.
- **Projects:** create a draft, select a category, then write in ordered
  paragraph, heading, image and video blocks. Give images descriptions. Saving
  a draft or privately previewing it does not update the public page.
  Type `/` to filter **Paragraph**, **Heading (H2)**, **Image** and **Video**;
  use arrow keys and Enter, or tap a choice. Escape closes the menu and leaves
  unchosen text literal. Chosen commands remove the query; media stays anchored
  to the chosen block while uploading, even if the caret moves.
- **Saving:** valid private drafts autosave after 2.5 seconds without a content
  change. **Save draft** saves immediately. Add a title, category and image
  descriptions first. Mark an image **Decorative image** only when it adds
  no information. A visible caption remains independent of this choice.
  Editing can continue during autosave. The next save uses
  the confirmed revision; the editor never silently adopts another tab's work.
  If a response is lost it checks the exact next revision and content. For
  **Save conflict** or **Save unconfirmed**, keep this tab open, preserve your
  edits and compare the latest saved draft in a second tab. Automatic retries
  and publication pause; manual saves still check the original revision.
- **History:** after saving and finishing transfers, choose an earlier revision
  to restore as a new private draft. The editor reloads with fresh previews.
  Earlier saved versions and the public snapshot remain intact. See
  [draft history](./draft-history.md) for retention and removed categories.
- **Reusing media:** select **Add image** or **Add video**, then **Choose from
  library**. To change a placement, select its block and **Replace in this
  block**. Check the new image description; the placement keeps its caption.
  Undo restores that placement. Other uses, older drafts and originals are
  retained. The [library](./media-library.md) shows saved uses; selecting a
  film checks its current processing state. A transfer started on a different
  device has no local resume or cancel controls.
- **Publish / Update published project** opens a review. Check the address,
  media readiness, Selected work order and biography destinations before
  confirming. If the homepage or catalogue changes before publication finishes,
  review the updated effects again. A project has one stable
  `/work/<slug>` address regardless of title or category changes. Unpublishing
  removes it from the index and that address, while keeping the draft.
  If you see **Film cleanup is pending**, check
  **Projects** again in a few minutes. This notice covers the whole site.
  Saving another draft keeps the notice. Check the current status in Projects.
  The [cleanup queue](./video-retirement.md) retires old permissions.
  A video used by another published post remains public.
  If you see **Publication unconfirmed**, use **Download local draft** and
  **Open latest draft** before retrying. A lost response can mean the change
  already went live. Check Projects for any pending film cleanup. The new
  tab opens the saved project without inserting pending local uploads. Compare
  the versions before editing. Changes in the new tab still autosave.
- **Delete project:** in a saved, unpublished editor, use **Delete project**, or choose
  **Delete** on its Projects list row. Explicitly unpublish live posts first.
  Finish edits, saves, uploads and film processing before using the editor action.
  Review the saved title, address and revision, and the irreversible warning.
  **Delete permanently** removes the post and its saved history, never uploaded
  files. Cancel/Escape before confirming makes no request. A confirmed editor
  deletion returns to Projects; a failed or uncertain response pauses editing
  and retries until you return to the list and check the latest saved state.
  See [permanent deletion](./draft-history.md#permanent-deletion).
- **Films:** reselect the same original to resume an interrupted upload. The post
  can be edited and saved while processing. When the service explicitly reports
  `previewReady: true`, **Preview** can play a limited private rendition before
  other qualities/poster are ready. This does **not** enable publication: every
  film must finish processing (`ready` or `published`) first. Older services
  without the marker keep the existing ready-only behavior.
  If a long private preview expires, use **Refresh
  private playback** to continue from the same position without reloading the draft.
  The picker displays the service's formats, size and optional duration limit.
  Known MIME aliases and generic/empty browser types for supported extensions
  resolve against that policy; the original file identity and fingerprint remain
  unchanged for recovery. Duration metadata in the browser is not a prerequisite.

Early preview URLs and expiry are temporary browser state, never draft payloads
or upload recovery records. Polling reports progress/readiness but does not replace
an active player's source—even when full processing completes. Reopening Preview
can use the full rendition; explicit **Refresh private playback** renews the
source while retaining the same video, time, pause/play intent and audio settings.
The early preview may be a variant HLS playlist with no poster.

## Case studies

Select up to three projects in **Homepage → Case studies**, override any category labels and
choose **Publish changes**. The homepage document stores only the ordered labels
and stable project slugs in `caseStudies`. The public page reads published
snapshots for those slugs. The first visible selection leads with an excerpt;
up to two more appear as supporting stories. Each title and preview links to
`/work/<slug>`. The first available image or video poster supplies the preview.
The index below lists all published projects by their actual categories, even
when no projects are featured. Legacy URLs use the same layout and Projects label.
On the default homepage, desktops with a hovering pointer preload the film
openings. The lead film plays muted when it comes into view. Hover a film
story or focus its link to switch playback.
It keeps playing after the pointer leaves. When another film starts, the previous
one pauses on its last frame. Hover or focus it again to resume from there.
Scrolling out of view pauses playback. Touch, smaller screens, Save-Data and reduced motion use stills.
Playback controls are on the individual project pages.
The poster or approved upload crop sets the frame. The film fits inside it.
Republish a post to refresh its preview. Unpublishing hides
it while retaining its selection so it can return when republished. Empty slots
are skipped; with no selections the section is omitted.

Production applied `supabase/migrations/202612120001_anya_case_studies.sql`
on 2026-12-12 with the [Contact stills migration](admin-cms.md#image-lifecycle).
For new installs it follows the CMS and Work migrations. This additive trigger
validates newly selected slugs against published
snapshots under the existing revision lock. Older biography-only saves retain
the selections. It adds no grants and does not change existing content. On app
rollback keep the trigger in place to preserve selections.

## Project details and release order

Apply the pending Anya migrations in filename order. First apply project
details and Contact validation, then private homepage revisions, image
dimensions, publication reviews and committed film delivery. Use the current application
with all migrations together. Never roll back by dropping private history
or assets. Check the rollback reader and writer with the same fixtures.
Close older editing sessions before enabling new writes. Confirm the old
application cannot publish over a newer private revision. Stop if a check
fails. These steps require separate production authorisation.

Image dimensions come from verified, normalised WebP files. Older images
without dimensions keep their natural proportions after loading. The
homepage checks published PDF availability with a storage HEAD request.
Both download paths still validate bytes and recheck the live publication.

For `PLAYER-021` and `PLAYER-022`, select a video in the body and open
**Film accessibility**. Paste a WebVTT file as text, select captions or
subtitles and check the language tag (initially `en`). Use a header, a blank
line and timed cues, with optional identifiers, settings and NOTE blocks.
Place STYLE or REGION blocks before the first cue. The browser interprets
these settings, so check the result in Preview.
The editor supports one track per placement. Use plain text for the
independent transcript. Neither field supplies the documentary caption.
Replacing the video keeps the placement text. Check it against the new cut.
All text shares the existing serialized block limits (80,000 UTF-16 units
and 140,000 UTF-8 bytes). Preview, compare and restore use the private draft.
Only a published snapshot can supply the public track or transcript.

In **Projects**, open **Project details**. Role and organisation each allow
120 characters. Use four digits for the production year. The optional homepage
excerpt accepts 600 characters. Leave it blank to use the first sentence of
project prose. The homepage displays up to four lines. The article displays
the credits. Preview and history use the private draft. Publish the project to
update both public views.

Apply `20261226000100_anya_project_details.sql` before deploying the new
reader. The new queries select `project_details`. Without the migration,
project reads fail and Selected work disappears. The migration preserves
older five-argument saves. An omitted details field preserves existing data,
and an empty object clears it. Publication copies the captured operation.
Permanent deletion clears details from retained receipts. This migration
also validates film text and preserves it in history. Close older editor
tabs before editing tracked films: older writers can strip the new fields.
Use a rollback build with film-text support for editing and publication.

Keep a rollback build that reads empty labels and explicitly decorative
images before editors save either format. Older readers reject these records,
which can make the homepage or a project return 503. Retain the schema and
compatible readers during rollback. Keep production changes approval-gated.

Next apply `20261227000100_anya_contact_links.sql` before the application
release. Both publishers validate Contact while holding the homepage row
lock. Existing copy stays intact. Check legacy copy for missing link words
before the next edit. Older clients may report a generic publish failure
when the new constraint rejects their copy. Retain the constraint on rollback
and use a client that explains how to correct the paragraph.

Before `20261227000200_anya_homepage_drafts.sql`, verify that `anya_is_editor()`
uses the installed CMS adapter. Check that the résumé function owner can
read active Anya rows in `private.cms_memberships` under forced RLS. Keep
the table private. Stop if the owner lacks access or the operator no longer
locks `cms-membership:anya:<user UUID>` during membership changes. Test a
current and a revoked editor with divergent rollback records before enabling
editing. Recheck permissions after any rollback.

Apply the homepage migration next. Opening Homepage
seeds private history from the live revision. Complete the
[biography link preflight](admin-cms.md#international-biography-domains)
before enabling writes, including résumé changes. Legacy PDF writes are
rejected. For a legacy PDF missing its link in custom copy, publish the
corrected Contact first. Review all changed sections before doing so.
Ordinary replacement leaves both documents unchanged.

Apply `20261227000300_anya_work_image_dimensions.sql` before enabling
uploads. An older schema rejects image registration after file transfer
and lacks the public PDF availability lookup. On rollback, retain both
migrations and keep editing disabled until a compatible writer is available.

Apply `20261227000400_anya_publication_reviews.sql`. Drain publication
in progress and keep old writers disabled through cutover. Old project RPCs
can withdraw work but reject unreviewed publication. Authenticated clients
lose direct access to `anya_homepage_publish`. CMS-only mode reads the
catalogue revision with the editor's session and uses the same reviewed
commit as the full editor. A legacy `anya_publish_portfolio` call can only
repeat the unchanged live document with a matching revision and clean draft.
Keep all six migrations on rollback. Verify the rollback reader against
new content and leave editing off until a compatible writer is available.

### Committed film delivery (VERIFY-023)

Each publication operation retains the homepage and catalogue revisions
the editor reviewed. The editor checks them before preparation, before each
film grant and at commit. A new review requires a new operation. The publisher
rejects a mismatched public playback path before acknowledging the grant.
A change during a grant can still
invalidate the review. Public playback requires a matching committed project
on each request. A stale grant, a lost response or delayed cleanup cannot
publish a film. A second live project using the same output keeps it available.
Continue to check the [retirement queue](video-retirement.md) until the service
acknowledges revocation. Requests already authorised can finish.

1. Confirm the Anya publishing tables and the `video_service` schema share
   the same primary PostgreSQL database. Inspect the migration ledger, owners,
   default privileges and scoped login. Stop on any mismatch.
2. Apply `20261227000500_anya_committed_film_delivery.sql` last. Keep the
   `anya_delivery` schema private. Apply the infrastructure grant template
   `video/migrations/anya-delivery-access.sql` for `anya_video_service`.
   Verify schema usage and function execution only. No site table grants,
   public RPC, service key or Worker credentials are required.
3. Before switching the film API, reconcile every public film and legacy
   grant with its current post, operation, acknowledged reference and
   `/public/anya/<video>/<generation>/master.m3u8` URL. Resolve missing or
   mismatched records with the owner. Verify signed editor previews separately.
4. Keep writes paused until every origin instance checks committed publication.
   Verify direct delivery, the gateway and the legacy proxy, including Range,
   conditional requests and preflight. Check live and denied cases, withdrawal,
   shared placements, outage behaviour and playback latency. Keep private R2
   buckets and uncached permission checks. If verification fails, keep public
   film delivery closed. Rolling back to grant-only authorisation reopens the
   disclosure window.

Run `npm run test:postgres` in Anya. With the matching `dextery-infrastructure`
checkout alongside Anya and its video dependencies installed, also run
`npm run verify:shared`. This shared check uses a
disposable local PostgreSQL cluster, real service and proxy handlers, and
synthetic bytes. Record both revisions with its result.

## Public project navigation

The homepage and every published entry use the same responsive header. On
desktop, hover or activate **Projects** for the three-column dropdown. On mobile,
the menu opens a full-screen sheet. Both menus mark the current project.
On entries, `Anya Kasuri` links home and the project title is in the browser
tab and a visible H1. An opening film or photo precedes that H1. Text-led
projects open with the H1. **All projects** returns to the homepage index.
Escape returns focus to the trigger; browser Back restores the selected project.
Reduced motion switches immediately, and native disclosure/links work without
JavaScript.

An unavailable index displays a message in the menu without taking down a valid
entry. A failed article load still returns 503; missing/unpublished slugs return
404, and invalid slugs do not trigger an index backend read.

## Service and storage

The database migration is `supabase/migrations/202612070001_anya_work_publishing.sql`.
It extends Anya's existing CMS schema and membership; it does not grant editor
access. Public reads expose category names and order, live snapshots, and
the current published PDF's opaque ID, byte length, and homepage revision.
The anonymous `anya_live_resume` function accepts no file identifier.
It returns null after withdrawal. It grants no table access or download rights.
The protected Astro routes check the current Anya editor before
using the server-only database client for drafts or mutations.

Post image originals, normalized image derivatives and PDFs remain in the private
R2 staging bucket. Astro serves an image only when a current published snapshot
references it, and the résumé route resolves the current verified PDF. Do not
configure object expiry on these persistent `work/` keys. Replaced files can be
retained privately for recovery. They are not part of the legacy public
`previews/*.webp` route.

The film service, worker and canonical browser upload code live in the private
`dextery-infrastructure/video/` directory. Configure `ANYA_VIDEO_API_URL` and
`ANYA_VIDEO_API_TOKEN` on the Astro **server**. Use a token and private video
bucket dedicated to Anya. The browser receives only per-part upload URLs,
short-lived private preview URLs, and published playback URLs. It does not send
large original files through Vercel.

For Anya, `ANYA_VIDEO_API_URL=https://media.dextery.dev`. Signed previews and
published HLS use that same host. Direct multipart PUTs go to Anya's private R2
bucket. Originals up to **10 GiB (10,737,418,240 bytes)** and **30 minutes** are
accepted. At the size limit the browser sends 320 resumable 32 MiB parts; it
never has to load the entire file into memory. The editor reads the current
limit from the authenticated film service when its upload picker opens.

The browser transfer code is vendored so this site can build from a standalone
checkout. When adopting an SDK change, copy the reviewed browser files together
into `src/lib/shared-video/`, compare the files and rerun browser tests:

```sh
for file in upload.ts player.ts player.css; do
  cmp "../dextery-infrastructure/video/client/$file" "src/lib/shared-video/$file" || exit 1
done
```

The recovery row shows byte-based transfer progress (including confirmed parts
after reopening), then the worker's latest checkpoint. Percentages apply to the
named stage or rendition. Queuing and inspection have no invented percentage.
Old services without telemetry still show “Processing video”. Both published
films and signed editor previews use the [shared player's below-video controls](./film-player.md).

Each published post revision uses its own film references. Replacing or
unpublishing a post retires only that revision's references. Reconciliation uses
durable, bounded batches with backoff, both on the blog list and via the existing
same-origin, editor-authenticated `POST /api/admin/publishing/reconcile`.
An optional, separately authenticated scheduler can continue without editor visits;
see the [film retirement runbook](./video-retirement.md) for its additive migration,
disabled-by-default endpoint and approval gates. Check for pending release work
after an outage; do not delete originals to withdraw a post.

## Local and rollout checks

Use `npm run check`, `npm test`, `npm run test:e2e` and `CMS_ENABLED=false npm run build`.
The browser fixtures stay on loopback; isolated database tests run the actual
migrations. For development with a local S3-compatible emulator, set
`ANYA_PUBLISHING_LOCAL_S3_ENDPOINT=http://127.0.0.1:<port>` and dummy credentials.
This option is rejected in production.

**2026-12-07 local acceptance:** Chrome uploaded a 60,458,814-byte film with
sound. After interruption and reload, reselecting the original uploaded only the
missing second part. The stored original matched the source checksum. Using
PostgreSQL 17, PostgREST, an S3 emulator, and separate API and FFmpeg processes,
the film played with audio at a 390 × 844 viewport. Saving edits kept the previous
snapshot live, republishing kept the post URL, and withdrawal removed public
access. A separate browser run created, saved, reopened, published and withdrew
a two-block post. These were loopback checks, not a production or physical-device
trial.

### Production activation — 2026-12-08 UTC

Work publishing is enabled on `https://anya-portfolio-liard.vercel.app`.
Migration `202612070001` (`anya_work_publishing`) and its exact source were
committed together in the existing migration ledger, followed by a PostgREST
schema reload. Source SHA-256:
`43fcb1007ce2f004742a502d8b3ceae04c3a2a99c074ec52ce81c3d60176f6bd`.
Do not replay this migration. An Anya-only backup was restored and compared
against the existing biography, asset records and editor memberships before
activation. No accounts or grants of editor membership were changed.

The production-only `ANYA_PUBLISHING_ENABLED=true` setting took effect in
`dpl_Ux5EgmpQPc6VW2BXuMX5rUX4KSMc` (Git `801f38f`). The previous deployment
was `dpl_DyjfE6BVoZFKHiHz42y8bMYXGxiF`. To roll back the app feature, disable
the flag and redeploy; retain the schema, content, and existing biography CMS.
If any films have since been published, reconcile their grants first as described below.

Verified on production:

- All nine new tables have RLS enabled. The site-server PostgREST reads for
  categories and posts returned `200` (three seeded categories, initially no posts).
  Direct anonymous access to these admin reads was denied.
- The two site admin endpoints changed from setup `503` to signed-out `401`.
  The homepage rendered the database-backed categories, and `/resume` rendered
  its empty state. No real editor browser session was available for this check.
- A transaction exercised draft creation, save, publish, public snapshot read,
  and withdrawal on the production database. It was rolled back; no verification
  post was visible to visitors or retained.

The shared film API, encoder and public film delivery were **not** part of this
activation. Production image/PDF uploads were not exercised during these checks.

### Film release — 2026-12-08 UTC

The film integration went live with Git `8f83fe6` on Vercel deployment
`dpl_2XYzzBssGugZWCKsEehQBWf3SY9M`. In a signed-in production Chrome session,
`/video` started a 33,554,688-byte MP4 upload. The draft saved with the second
part interrupted. Reloading and reselecting the original uploaded only part 2;
one video block remained, and the stored SHA-256 matched the source. Signed
preview and published HLS both played. After withdrawal, the post and its public
playback returned 404. The verification draft and original remain private.

An interruption is reported in the upload's recovery row. Resume controls
become available after the editor loads the draft. The final browser regression
also covers a slow draft load and an unconfirmed upload reservation.

The category writer was updated in `202612080004_anya_category_names.sql`.
It frees only conflicting names during swaps and works with PostgREST's
`safeupdate` guard. Capitalization changes were exercised with the production
guard and service role in a rolled-back transaction; category data was preserved.

### Rollout procedure

For an approved rollout:

1. Check the migration ledger. The original Work/category migrations and the
   separate case-study migration `202612120001` belong to the existing base
   release; do not replay them. This media candidate adds `202612120002` film
   retirement, `202612120003` private history and `202612120004` media library,
   in that order. The media schema is independent of `0001`, which is unchanged
   here. Apply only missing migrations with approval before an app release.
   Verify the schema cache and editor/outsider/anonymous boundaries. Roll the app
   back first if necessary; keep history, originals and outstanding retirements.
2. Provision the project-scoped video integration using the infrastructure
   runbook. Configure multipart CORS for the actual site origin. Keep the video
   service's private bucket off the public Worker.
3. In an isolated preview, upload a PDF, image and film with sound. Interrupt
   the film transfer and resume it. Verify private draft denial, preview playback,
   category ordering, publish/update and unpublish, including direct media URLs.
4. Enable the publishing flag and deploy only with owner approval. Keep the
   paragraph CMS active throughout. Disabling the publishing flag hides work and
   download routes; it does **not** revoke existing film grants. Withdraw those
   publications and reconcile before disabling the flag if withdrawal is needed.
