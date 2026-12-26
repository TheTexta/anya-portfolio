# Project publishing

The homepage biography continues to use the original [paragraph CMS](./admin-cms.md).
The additional publishing features are gated by `ANYA_PUBLISHING_ENABLED=true`
and `CMS_ENABLED=true`. With work publishing off, the index contains the three
initial categories and no posts. The homepage omits the résumé phrase until a
published PDF is confirmed. Direct visits to `/resume` still explain when no PDF
has been published. Nothing needs production credentials to render the bundled homepage.

## Editing

- **Homepage:** edit the biography and its inline previews. Add, rename or reorder
  categories; when removing a category with posts, choose their new category.
  Review the selected PDF before choosing **Publish résumé**. The homepage `résumé`
  link at `/resume` then downloads the file from `/api/publishing/resume`. PDFs and post images can be up
  to 4 MiB; the video picker shows the film service's separate size and format limits.
- **Blog posts:** create a draft, select a category, then write in ordered
  paragraph, heading, image and video blocks. Give images descriptions. Saving
  a draft or privately previewing it does not update the public page.
  Type `/` to filter **Paragraph**, **Heading (H2)**, **Image** and **Video**;
  use arrow keys and Enter, or tap a choice. Escape closes the menu and leaves
  unchosen text literal. Chosen commands remove the query; media stays anchored
  to the chosen block while uploading, even if the caret moves.
- **Saving:** valid private drafts autosave after 2.5 seconds without a content
  change. **Save draft** saves immediately. Add a title, category and image
  descriptions first. Editing can continue during autosave. The next save uses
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
- **Publish / Update published post** commits a snapshot. A post has one stable
  `/work/<slug>` address regardless of title or category changes. Unpublishing
  removes it from the index and that address, while keeping the draft.
  If older video links are awaiting [cleanup](./video-retirement.md), check
  **Blog posts** again in a few minutes. This notice covers the whole site.
  A video used by another published post remains public.
- **Delete post:** in a saved, unpublished editor, use **Delete post**, or choose
  **Delete** on its Blog posts list row. Explicitly unpublish live posts first.
  Finish edits, saves, uploads and film processing before using the editor action.
  Review the saved title, address and revision, and the irreversible warning.
  **Delete permanently** removes the post and its saved history, never uploaded
  files. Cancel/Escape before confirming makes no request. A confirmed editor
  deletion returns to Blog posts; a failed or uncertain response pauses editing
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

Select up to three projects in **Homepage → Case studies**, label their categories and
choose **Publish changes**. The homepage document stores only the ordered labels
and stable project slugs in `caseStudies`. The public page reads published
snapshots for those slugs. The first visible selection leads with an excerpt;
up to two more appear as supporting stories. Each title and preview links to
`/work/<slug>`. The first available image or video poster supplies the preview.
The index below lists all published projects by their actual categories, even
when no projects are featured. The stacked variants (A, C, D) retain **Read more**
links and show the current study’s label in the desktop Projects button.
On the default homepage, desktops with a hovering pointer preload the film
openings. The lead film plays muted when it comes into view. Hover a film
story or focus its link to switch playback.
It keeps playing after the pointer leaves. When another film starts, the previous
one pauses on its last frame. Hover or focus it again to resume from there.
Scrolling out of view pauses playback. Small screens and reduced motion use stills.
Playback controls are on the individual project pages.
The poster sets the frame’s aspect ratio before playback. Once the stream loads,
its dimensions take precedence unless the upload has an explicit crop.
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

## Public project navigation

The homepage and every published entry use the same responsive header. On
desktop, hover or activate **Projects** for the three-column dropdown. On mobile,
the menu opens a full-screen sheet. Both menus mark the current project.
On entries, `Anya Kasuri` links home and the project title is in the browser
tab and the article’s screen-reader-only H1.
Escape returns focus to the trigger; browser Back restores the selected project.
Reduced motion switches immediately, and native disclosure/links work without
JavaScript.

An unavailable index displays a message in the menu without taking down a valid
entry. A failed article load still returns 503; missing/unpublished slugs return
404, and invalid slugs do not trigger an index backend read.

## Service and storage

The database migration is `supabase/migrations/202612070001_anya_work_publishing.sql`.
It extends Anya's existing CMS schema and membership; it does not grant editor
access. Public reads expose category names/order, live snapshots, and whether a
résumé exists. The protected Astro routes check the current Anya editor before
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
checkout. When adopting an SDK change, preserve the [player differences](film-player.md#shared-source)
in `src/lib/shared-video/`. Check the uploader here and run the fleet commands
from the sibling infrastructure checkout:

```sh
cmp ../dextery-infrastructure/video/client/upload.ts src/lib/shared-video/upload.ts
cd ../dextery-infrastructure
node scripts/dex.mjs audit anya
node scripts/dex.mjs verify anya --feature film.playback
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
