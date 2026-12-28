# Private media library

## Media workspace

**Media** (`/admin/media`) shows registered homepage uploads, project images,
films and résumé PDFs, newest first. Inspect a file to preview it, download a PDF,
or follow links to saved uses. Up to six placements are shown alongside the total.
The inspector checks all placements for published projects. An older live use
still appears in the summary when the six listed revisions are private.
Counts cover saved project placements. The list also identifies protected
files, such as the current résumé or a saved homepage image. Film readiness
describes processing. A service grant alone cannot establish public playback.
Check the published project and [delivery rules](work-publishing.md#committed-film-delivery-verify-023).
Bundled assets, external embeds and unregistered bucket objects aren't included.
Save any open drafts before using **Delete file → Delete permanently**. A
browser-only edit isn't a saved placement. Post deletion never deletes files.

The authenticated, no-store `GET /api/admin/publishing/uploads` list and single
item inspection use a separate server-only read model. `POST /uploads/:id/delete`
under the same API requires same origin, editor access, the reviewed upload
timestamp, kind, pending state and explicit confirmation. `anya_reserve_removal`
rechecks under the registration lock before removing the item from selection
and writing a private cleanup receipt in one transaction. New saves and restores
lock their referenced rows. A replaced résumé is eligible, the active one is not.
Draft, history, pending publication, snapshot, grant and retirement uses block
deletion. Pasted links containing an upload UUID in the homepage, posts or
retained versions also protect the upload, including percent-encoded IDs.
Retired film references retain their IDs independently of uploads.

Only private, complete homepage images past the five-minute upload window are
eligible. The two-minute PUT signature is dated before registration, so an
insert delay cannot extend the write window. Published addresses and promotions remain protected, including public
copies left by a previous failed publish. Homepage writes must claim the row
before writing a derivative. If finalization is interrupted, let the writer
drain (runtime must be bounded below 30 minutes), then the same editor can
retry `POST /api/admin/uploads/:id` after 30 minutes. It uses a fenced claim,
create-only PUT and read-back on conflict; never manually clear the claim.
The server
uses exact Anya-owned keys, checks the stored digest metadata, issues conditional
deletes and checks absence. It never lists a bucket or removes published images.
For films the project service must confirm ready/private state, no references,
safe deletion of source and derivatives, and the exact removed ID. The site
requires `GET /videos/:id/delete-unused` to confirm eligibility before reservation,
then `POST` to the same route after reservation. Legacy uploads without certified
ownership and remote processing history remain protected. See the shared video
service's `video/delete-unused.md` for migration 004 and the Anya-only opt-in.

The private receipt pins the original storage scope, keys, sizes, ETags and
digest metadata. Retries tolerate missing files but reject replacements and
account changes. If confirmation is lost, refresh Media. **Cleanup pending → Inspect → Retry
cleanup** resumes the reserved operation. No automatic retry, undo, or global
cleanup runs. On persistent errors check scoped storage access, object metadata,
the video service and the receipt; never clear the reservation to make a file
selectable again.

Local release sequence (requires owner approval): after history, library and
contact stills, apply `20261213050101_anya_delete_post.sql` then
`20261213050102_anya_media_removal.sql`. The app's Media inspection can deploy with
`CMS_MEDIA_DELETE_ENABLED=false` (the default), without a film-service upgrade.
Post deletion is separate from file removal and does not need `delete-unused`.

Before separately enabling file removals, release the video service's
`delete-unused` operation and Anya-only opt-in, then drain older app writers.
Verify scoped HeadBucket, HeadObject, create-only PutObject and conditional
DeleteObject behavior against dedicated fixtures before setting the server-only
`CMS_MEDIA_DELETE_ENABLED=true`. Roll back app removal controls first; retain
both schemas, receipts and service retry support until all jobs resolve.
Production storage and video deletion are not exercised by local tests.

### Opt-in shared catalogue

With the CMS and work publishing enabled, set the server-only
`DEXTERY_MEDIA_ENABLED=true`, `DEXTERY_MEDIA_ORIGIN` to the canonical HTTPS
origin of the shared service, and `DEXTERY_MEDIA_TOKEN` to an `anya`-scoped
bearer. The service must already enable `/assets` for Anya. The opt-in defaults
off. The [shared media API contract](../../dextery-infrastructure/docs/media-api.md)
and deployment prerequisites live in the infrastructure repository.

In **Media**, choose a shared type under **Show** to browse images, GIFs, audio,
or PDF documents. **Upload file** adds a private original to that catalogue;
uploads go directly to storage over the service's multipart protocol. **Inspect**
shows the latest processing state and opens a private preview or PDF download.
If a transfer is interrupted, inspect the uploading item and use **Resume upload**
with the same original. If processing fails after the transfer, use **Retry
processing** on the existing item. Reopen a file to refresh an expired preview.
Neither signed upload URLs nor signed previews are saved. **Choose a new upload**
clears the local resume selection and leaves the existing remote upload intact.

Shared non-film files are managed here for upload and private inspection only.
The homepage, résumé and post image pickers still use Anya's existing uploads.
Films appear once, in the site's existing upload list. Continue to upload or use
films in the project editor; Anya's registered `/videos` workflow still owns
placement, publication, retirement and removal. The new editor-only proxy
requires same-origin POSTs, rejects film operations, and has no publish,
unpublish or delete route. The shared workspace distribution, public rendering
and database schema are unchanged. Turning the opt-in off hides the shared
controls and closes the proxy; the remote uploads remain available to the
service.

The three files under `src/lib/dextery-media/` are copied from
`dextery-infrastructure/video/client/`. The existing `src/lib/shared-video/`
copy remains the film integration's independent compatibility dependency.

Local browser coverage uses synthetic Anya membership and media fixtures:

```sh
PLAYWRIGHT_CHANNEL=chromium npm run test:e2e -- shared-media.spec.ts
ANYA_E2E_SHARED_MEDIA=false PLAYWRIGHT_CHANNEL=chromium npm run test:e2e -- shared-media.spec.ts
```

Before any approved rollout, verify real scoped credentials, storage CORS,
preview delivery and the existing film lifecycle in the intended environment.
The local fixture does not run the shared service or reach storage.

## In-post picker

Local source only; this change does not deploy a migration, alter storage, or
publish content. Apply after the existing Anya CMS/work-publishing migrations and
`202612120003_anya_draft_history.sql`.

## Route and editor integration

- The authenticated publishing route handles `GET /media` by calling
  `listMedia(client, url.searchParams)` **after** the publishing feature gate and
  existing Anya editor-membership guard. Use the guard's service client; an
  authenticated Supabase session alone does not grant database access.
- The endpoint uses private, no-store JSON responses and a single, service-only
  database RPC. It neither
  calls the shared video service nor returns storage keys, hashes, uploader IDs,
  arbitrary media URLs, or deletion permissions.
- `publishing-editor.ts` calls `openLibrary(host, "image" | "video", choose)`.
  Its cleanup callback removes only that picker and ignores late requests on
  panel close, replacement or page teardown. The editor checks the original
  block and asset identity at selection, restores focus and checks video readiness.
- `choose` receives `{ id, alt? }`. The description is a suggestion from saved
  placements, not a substitute for describing the new context. Reconstruct
  image previews using the existing authenticated image route; do not persist
  client URLs or copy historical captions to new placements automatically.
- The inline picker uses class-only `.cms-action` secondary buttons and a native
  `.cms-field` with an explicitly associated, mount-unique search ID. It keeps
  the 100-character limit and disables duplicate reads before the first await.
  Native forms/buttons support Tab, Enter and
  Space. A labelled search, live loading/error/empty status, retry, image fallback,
  and previous/next paging are included. It is not a modal or focus trap.
- Picker disposal is idempotent on caller close, ancestor removal and
  `astro:before-swap`. It disconnects the gallery, removal observer and focus
  listeners; late responses cannot update a disposed picker. Refresh retains
  keyboard focus ownership, but never takes it back after an intentional blur
  or a move outside the picker.
- The shared contact sheet shows uncropped images. Select a thumbnail to use it
  in the draft. Expand a caption to check its ID and saved placements without
  choosing the image; a single match shows these details immediately.
  **Clear search** returns to the first page. The Add media panel
  introduces reuse before upload, shows selected local filename/size, and reports
  measured image-transfer progress separately from storage confirmation. Neither
  selecting nor uploading publishes the media.

## API contract

`GET /api/admin/publishing/media?kind=image&q=project&limit=12&offset=0`

| Parameter | Meaning |
| --- | --- |
| `kind` | Required: `image` or `video`. PDFs are never listed. |
| `q` | Optional literal, case-insensitive substring of ID, project title/slug, saved image alt, or caption; max 100 characters, no control characters. `%`/`_` are literal, not wildcards. |
| `postId` | Optional Anya project UUID; includes its current draft, public snapshot, preparing operation and retained journal placements. |
| `limit` | Integer 1–24, default 12. |
| `offset` | Integer 0–10000, default 0. |

Unknown and duplicate parameters are rejected. Each page is ordered by upload
time descending, then ID descending. Offset paging is bounded and deterministic
for unchanged metadata; concurrent uploads can shift pages. Reopen/search to
refresh. The inline picker searches project names rather than fetching another
unbounded project catalogue.

Response:

```ts
{
  items: [{
    id: string,
    kind: "image" | "video",
    createdAt: string,
    label: string,
    alt: string | null,
    visibility: { draft: boolean, published: boolean, history: boolean, pending: boolean },
    usageCount: number,
    usedIn: [{
      postId: string, title: string, slug: string,
      visibility: "draft" | "published" | "history" | "pending",
      revision: number
    }]
  }],
  nextOffset: number | null,
  limit: number,
  historyCoverage: "saved-drafts-and-publication-journal"
}
```

`usedIn` is capped at 12 distinct document placements (duplicate blocks in a
document count once); `usageCount` and visibility flags cover **all** placements.
Published/draft placements precede pending/history entries. Titles and revisions
belong to each saved source, so private rewrites do not relabel public snapshots.
The upload tables currently contain no original image/video filename or film
title: a saved description/caption is used when available, otherwise an explicit
image/video ID. No filename or readiness is invented.

## Truthful visibility and history seam

- `draft`: current saved `anya_work_posts.blocks`, including drafts of already
  published projects. Unsaved browser edits are not discoverable.
- `published`: the **current** `anya_work_published_posts` snapshot only.
- `pending`: retained publication operation whose state is `preparing`; it may
  be expired but unreconciled. Listing does not mutate/reconcile it.
- `history`: older saved draft revisions from `anya_work_post_history`, plus
  non-current publication-journal snapshots, including aborted and unpublish
  operations. This means retained private history, **not** proof that the media
  was ever public. The saved-history row for the current revision is represented
  by its current draft placement rather than duplicated as history.

`anya_work_saved_media_placements` is a service-only, security-invoker view joining
`anya_work_post_history` to its owning Anya post for the slug, preserving each
historical title and media block. The stable `(post_id, revision)` key becomes
`saved-draft:<post_id>:<revision>`. Its join seam emits:

```text
kind text, media_id text, post_id uuid, title text, slug text,
visibility text ('history'), revision integer, source_id text,
alt text, caption text
```

The main placement view unions this seam. Any future history-source change must
preserve that shape and stable namespaced source IDs. Keep
`security_invoker = true`, revoke all from `public`, `anon`, `authenticated`, and
grant select to `service_role`. No second history journal is created.

No placement, reference count, usage flag or absence from this list authorizes
deletion. Original recovery objects, browser-only edits, other systems,
in-flight transfers, and service publication references are not exhaustively
inventoried. Library selection never deletes or unpublishes anything.

## Offline verification

```sh
node --import tsx --test tests/publishing-library.test.ts
node scripts/check-deletion-races.mjs  # disposable local postgres:15-alpine, no pull
node --import tsx --test tests/publishing-library-ui.browser.ts
npm run test:e2e -- publishing-ui.spec.ts
npm run check
```

Database tests apply migrations to disposable PGlite, exercise the real RPC,
permissions/RLS, history seam, publication/draft differences, literal search,
duplicate placement collapse, bounds, and deterministic pages. UI tests use the
installed Playwright browser with an in-memory document and intercepted requests;
no service, login, deployment, or external network is needed. The publishing
browser suite exercises placement, undo, stale responses, desktop/mobile layouts
and route authorization with a loopback backend.

The `.browser.ts` test is intentionally opt-in: CI currently installs browser
binaries after `npm test`, so it must not become a prerequisite for the unit-test
step. Run it explicitly after Chromium has been provisioned; no install is
performed by the test itself. This candidate includes the required history
migration directly; no alternate migration path is needed.
