# Private post revision history

`202612120003_anya_draft_history.sql` is an additive, Anya-only migration after
the existing CMS and Work migrations. The media release orders it after
`202612120002` (video-reference retirement); the separate `202612120001`
case-study migration is not a media dependency and is unchanged in this candidate.
This is local source, not an applied production change. Deployment and migration
application need separate owner approval; no membership or feature gates change.

## Retention and access

`public.anya_work_post_history` has primary key `(post_id, revision)` and columns
`title`, `category_id`, `blocks`, `project_details`, `saved_at`. A trigger retains the initial draft
and each subsequent post revision, including manual saves and idle autosaves
through the ordinary save RPC. Publication/withdrawal and category moves also
increment the post revision and retain that revision's **private draft state**.
This is not a published-snapshot timeline; the existing publications and live
snapshot relations remain separate. Revisions before the project details migration
have empty details. Restoring one clears the private draft's optional fields.

The migration seeds each existing post's current revision while holding the
writer lock. It cannot recover private drafts overwritten before installation,
and deliberately does not import historical publication journal rows.

History has RLS and no anonymous/authenticated grants or policies. The service
role can select history, but cannot insert, update or delete it directly; only
the restricted trigger records revisions. The caller must enforce the existing
Anya editor check before using the service client. New RPC execution is likewise
service-only, with a fixed empty search path.

Blocks retain authored text and links, canonical image and video identifiers,
documentary captions, alt text and explicit decorative flags. Each film may
also retain one authored WebVTT track and a plain-text transcript
(`PLAYER-021`, `PLAYER-022`). Restoring a version replaces these fields in
the private draft. The last publication remains unchanged until republished.
Arbitrary properties, image delivery URLs, film playback URLs and signed
private preview URLs are discarded before storage. Do not add
expiry/cleanup for history or its private media without a separate retention
decision. Retaining a video identifier does not create or extend a public film
grant.

## Permanent deletion

Apply `20261213050101_anya_delete_post.sql` after history and the media library,
before releasing this editor. In **Projects**, open a live project and explicitly
**Unpublish** it first; deletion never unpublishes automatically. Choose **Delete**
on the draft row, or **Delete project** inside its saved, unpublished editor.
The editor action waits for unsaved edits/save errors, saves, uploads and attached
film processing to be resolved. It never saves or cancels an upload for you.
Review the exact saved title, `/work/<slug>` address and revision, plus the
irreversible warning, then choose **Delete permanently**. Cancel or Escape before
confirmation performs no request and leaves the draft unchanged. Confirmation
disables repeat submission and dismissal until a response arrives.

Confirmed editor deletion replaces the current browser entry with **Projects**,
without a leave-with-unsaved-changes prompt or another save. A stale, denied or
uncertain response disables further deletion and editing in that tab; return to
the list and inspect the latest saved state before considering another review.
List deletion likewise requires a refresh after any failed/unconfirmed attempt.

The same-origin, editor-only `POST /api/admin/publishing/posts/:id/delete`
checks the saved revision and slug under the post lock. Live snapshots,
preparing operations and desired video grants block removal. The transaction
removes the draft and all saved revisions, strips authored content from retired
publication operations, and keeps operation IDs, states, revision numbers and
film references for retirement. A private receipt reserves the old ID and slug
so a stale homepage link cannot point to another post. Files are untouched.
Rolling back the UI cannot recover a deleted draft. Keep the schema and receipts.

For media dependency/usage checks, include historical rows:

```sql
select h.post_id, h.revision, b->>'assetId' as image_id, b->>'videoId' as video_id
from public.anya_work_post_history h
cross join lateral jsonb_array_elements(h.blocks) b
where b->>'type' in ('image', 'video');
```

Asset IDs remain JSON strings; compare `assetId` to `assets.id::text`. Do not
ignore history just because the current draft/public snapshot removed the media.
No new asset/category tables or foreign-key claims are introduced. Historical
category IDs do not prevent removing/replacing a category.

## Server contract

- `listHistory(client, id, before?: string | null)` returns only
  `{ versions: [{ revision, title, savedAt }], nextBefore }`. Pages contain at
  most 20 newest-first revisions; `nextBefore` is the last returned revision
  when another page exists. Pass it back as a decimal string. The cursor is
  exclusive and independent of timestamps, including identical save timestamps.
  Missing posts return 404; malformed cursors return 400. No blocks, storage
  keys or media URLs are included.
- `restoreDraft(client, id, { revision, sourceRevision })` reads the selected
  version only from that post, then calls the existing validated `savePost`
  path with the current expected revision. It returns the full ordinary admin
  post response, including protected image endpoint URLs. It preserves the slug,
  creates a **new** private revision and leaves existing history, public snapshots,
  film references and current publication status untouched. If currently
  published, the restored content remains unpublished changes until explicit
  publication. Unknown versions return 404; invalid content/media/category IDs
  return 400; stale revisions or active publication return 409.
- `readHistoryVersion(client, id, source)` backs the protected
  `GET /posts/:id/history?revision=N` comparison read. It returns only validated
  title, category, project details and ordered blocks for that post and revision, without media URLs, and
  changes nothing. **History → Compare** renders it beside current editor content
  as inert plain text; it includes unsaved editor changes and never restores them
  implicitly. Restore remains a separate confirmed action.

A removed historical category or media record must be repaired/reintroduced
explicitly before that version can be restored. Restore never silently substitutes
a category, drops media, rewinds the revision counter, or publishes content.

## Verification

`npx tsx --test tests/publishing-history.test.ts` runs the new service functions
against the existing isolated PGlite approach, applying the checkout's migrations
in filename order. No network or deployed database is used. Keep the migration
and server release together; rollback the UI/routes first and retain the history
schema and media for recovery.

The isolated history tests apply the checkout's SQL and use no remote schema,
deployment or external network. The loopback `publishing-ui.spec.ts` browser suite
covers list and in-editor deletion, keyboard cancellation, narrow-screen review,
busy/unsaved/processing guards, exact request identity and uncertain responses.
