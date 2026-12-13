# Private in-post media library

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
- The inline picker inherits `publishing-button`, `publishing-field`, and current
  monochrome Tailwind/admin styles. Native forms/buttons support Tab, Enter and
  Space. A labelled search, live loading/error/empty status, retry, image fallback,
  and previous/next paging are included. It is not a modal or focus trap.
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
