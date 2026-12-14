# Shared CMS workspace — local integration

This checkout pins the shared CMS workspace at 1.4.0. Use the infrastructure
repository's `cms/sync.mjs` to update the vendored sources and fonts.

## Ownership and visual boundary

- `src/layouts/AdminLayout.astro` wraps admin/login pages in the vendored
  `Workspace.astro`: Anya branding, View site, appearance, sign-out and
   Homepage, Blog posts and [Media](media-library.md#media-workspace) navigation. Its footer opens Dexter Young's portfolio in a new tab.
- `src/styles/admin-workspace.css` is the host adapter. It maps the existing
  editor's fields, buttons, borders, dialogs and BlockNote to shared monochrome,
  square-edged Red Hat Text/Display tokens. Selectors are scoped to `.cms`, except
  the first-focus keyboard skip link scoped to the admin body.
- System/light/dark preference uses the shared core's local-storage key. Only
  admin pages import the workspace and adapter. Public routes, case-study
  presentation, media player and global tokens are unchanged.
- Existing IDs, keyboard/slash/link/undo behavior, private autosave, résumé and
  category workflows, film journals/resume and explicit publication remain.

### Compact Figma masthead

The host uses the Infrastructure CMS references `117:645`, `133:1005`,
`133:1129` and `117:708` from `QccgILPVCw0Uofge2n2i3e`.
The shared workspace owns the full-width rule, ticks, 16px masthead inset,
32px desktop / 60px mobile bar, centered navigation and Account disclosure.
With measurement and scroll timelines available, the masthead stays fixed on
desktop and scrolls away on mobile. Scroll to the top or focus a masthead
control with the keyboard to bring it back.
**Account** reveals **View site**, **Appearance** and authenticated **Sign out**;
Homepage / Blog posts / Media use `aria-current="page"` for the active underline.

Editor pages use `.cms-body` for shared 48px / 20px / 16px content gutters.
The active tab labels Homepage, Blog posts and Media; the individual post editor
has its own `.cms-heading` title. Quiet preview/history/back actions
use `.cms-link`; publishing and recovery retain their existing controls and IDs.
The host deliberately does not override the masthead inset or the shared heading
size. No public layout, editor implementation, authentication or save flow changes.
Browser tests now open Account before changing appearance or signing out.

Host verification for this compact-masthead change: the workspace and admin
Chromium suites passed all 15 tests, including theme persistence, sign-out,
publication cancellation, conflict recovery and 320px overflow. `git diff --check`
and `npm run check` passed.

## Authoring

Admin copy is kept brief: sign-in retains access/password-reset guidance, and
editors retain upload limits, private/published distinctions, recovery instructions
and deletion warnings without repeating the workspace feature list. Shared
workspace sources and public-page copy are unchanged.

### Native control integration

The host's login, homepage settings, post list/editor and media inspection use
the pinned class-only `.cms-action`/`data-tone` and native `.cms-field` contracts.
Anya remains native Astro; there is no React adapter or additional workspace
mount. Existing IDs, field names/limits, native select options, disabled guards,
private saves, explicit publishing and removal confirmations remain host-owned.
Final permanent-delete actions use the danger tone. Native dialogs retain their
busy/cancellation rules, and `method="dialog"` continues to close without writes.
The homepage Publish changes/Publishing… action and the post publication action
reserve both native `.cms-action-label` strings from initial markup; their
existing busy flags update `aria-busy` and which label is exposed without moving
the control or replacing its node.

The scoped `.cms [hidden]` rule is intentional: shared actions have a display
rule, but hidden retries, paging and confirmations must have neither a visible
box nor a focus target. The old publishing-button/primary/field style clones are
retired only after tracing their generated factories. File inputs, inline
biography phrases, BlockNote commands and film controls retain their specialised
native interactions rather than being forced into generic actions.

`tests/e2e/cms-adoption.spec.ts` checks native control associations and destructive
tones against the real workspace CSS. The opt-in isolated picker browser suite
also checks simultaneous search IDs, pending duplicate guards, hidden retries,
video selection, focus ownership, ancestor removal and Astro-swap teardown.

1. Use **Add image/video → Choose from library** before uploading another copy.
   Search project names, descriptions or IDs; **Clear search** resets pagination.
   Select a thumbnail to choose an image, or expand its caption for the ID and
   saved placements. Images have authenticated previews; saved usage is still
   evidence of placement, not deletion permission. Films are checked for
   readiness only after selection. No filenames/readiness are invented.
2. Upload instructions show accepted formats and limits. A selected filename/size
   is local-only. Image progress reports measured bytes sent, then indeterminate
   storage confirmation; neither means publication. Lost/timeout responses tell
   the author to check the library before another upload. Films retain their
   existing multipart verification, resumable originals and processing progress.
3. **Go to block** identifies each block by position/type/content. Select it, then
   use **Move up/down**; Undo reverses ordering changes.
4. **Preview → Desktop/Mobile** displays the current editor privately, including
   unsaved text, links and media. Mobile constrains content to 390px (or available
   space). Changing width does not recreate/reset the film player. This is a
   content/reading-order preview, not a pixel-exact public-page emulator, and
   creates no public/shareable preview route.
5. **Publish** (or **Update published post**) opens a review with title, category,
   ordered block/media counts, image-description/readiness checks and visibility
   consequences. Cancel returns to editing. Final confirmation performs the
   normal revision-checked save, then explicit publication. Autosave pauses while
   review is open; changed content requires another review; failed saves never
   proceed to publication. Closing review during a slow save cancels publication
   while allowing that private save to finish.
6. **History → Compare** shows a saved revision beside the current editor,
   including unsaved changes, as inert plain text. Order, links, captions,
   descriptions and media IDs are included, not private delivery URLs. It is
   side-by-side comparison, not a word-level diff. **Restore** keeps its existing
   confirmation and stale-write checks, creates a new private draft and never
   publishes. Save current edits and finish uploads first.
7. Conflicts/unconfirmed saves pause autosave and publishing, retain local edits,
   and offer **Download local draft** plus **Open latest draft** in another tab.
   The downloaded JSON is a private manual-recovery copy, not an automatic import,
   media backup or authoritative revision. Store it securely; it contains authored
   content and canonical media IDs, but no signed preview URLs. Never reload the
   editing tab before keeping/reconciling its edits.

## Server-only access comparison

`CMS_ACCESS_MODE` defaults to `legacy`. The only other supported value is
`shadow`. Do not expose it as a `PUBLIC_*` variable.

`verifyEditor` is shared by login and every existing protected request. It:

1. Verifies the session through `client.auth.getUser()`.
2. Runs the existing `anya_is_editor` RPC on that same user's session client.
3. In shadow mode calls `projectAccess("anya", "shadow", legacy, lookup)`; lookup
   uses **that verified user's client**, never the service-role client:
   `client.rpc("cms_has_access", { p_project: "anya" })`.
4. Preserves the legacy decision even if shared access disagrees, is unavailable,
   returns non-boolean data, or throws. Logs contain only the shared helper's
   fixed project/mismatch/unavailable labels, not users, credentials or raw errors.

`shared` and unknown modes deliberately fail closed as configuration errors. This
is comparison only, not shared-membership enforcement or a migration. Anya's
special RLS/grants and `private.anya_portfolio_editors` still govern homepage
publication; the existing authenticated application guard still gates privileged
work/media/history operations. Shared membership alone cannot make those
database operations work or grant an unrelated site account access. Enabling
shared enforcement requires separate coordinated RLS/RPC review and approval.
Missing `cms_has_access` during shadow rollout is reported as unavailable without
removing legitimate legacy access.

The optional `dextery-infrastructure/operations/adapters/anya.cutover.proposed.sql`
would change what `anya_is_editor()` enforces in **both** supported modes.
It has not been installed. After an approved database switch, changing an
environment variable would not roll it back. Reconcile revoked users before
the separate compensating database rollback. Service-only publishing still
depends on a fresh server-side editor check.

Revision comparison adds only a read to the existing protected history route:
`GET /api/admin/publishing/posts/:id/history?revision=N`. It validates the post and
decimal revision, reads the existing composite-key history row, strips delivery
URLs using the current block parser and returns title/category/blocks. Existing
private/no-store/noindex/non-frameable headers and editor guard apply. No schema
or policy changes are needed; the previously required history migration must
already be present.

## Offline verification

```sh
npm run check
npm test
npm run test:e2e -- tests/e2e/workspace.spec.ts tests/e2e/admin.spec.ts tests/e2e/publishing-ui.spec.ts tests/e2e/work.spec.ts
CMS_ENABLED=false ANYA_PUBLISHING_ENABLED=false npm run build
```

Use synthetic loopback fixtures only. Browser configuration explicitly exercises
shadow mode and keeps optimized dependencies in `.astro/e2e-vite` when
`ANYA_E2E=true`, so a dependency symlink does not share another checkout's cache.
Run Astro-based test/check/build commands sequentially: the unit suite also
starts an Astro server and concurrent builds can invalidate its module runner.

Verification covers shared-RPC mismatch/failure without access widening, direct
anonymous denial, theme persistence/scoping, phone-width fields, media reuse and
progress, block order, preview, cancel/confirm publication, failed-save recovery,
comparison/restore, keyboard and resumable-film regressions. No live R2/Supabase,
production authorization acceptance or deployment is implied. The installed
dependency symlink can cause Vite to refuse the existing public Instrument Serif
font path in local mobile Work tests; those tests still pass. Production build
still reports the existing large client-chunk advisory.

### Local result — 2026-12-12

On isolated base `174ccfc`, with installed dependencies symlinked and synthetic
fixtures only:

- `npm run check`: 113 files, no errors/warnings/hints.
- `npm test`: 68 passing tests, including isolated history/RLS and shadow access.
- The four targeted E2E suites above: 46 passing tests, including cancel during
  a slow publication save; no publication follows cancellation.
- Workspace E2E repeated in installed Playwright Chromium: six passing tests.
  Final mobile visual review used Chromium captures because this machine's Chrome
  159 screenshot compositor repeated tiles after viewport/theme changes; Chromium
  captures and single-workspace DOM checks showed no duplicate UI.
- Opt-in `tests/publishing-library-ui.browser.ts`: six passing tests (including
  its parent test), covering keyboard selection, clear/search/paging and teardown.
- Disabled-CMS production build and `git diff --check`: passed. All eight
  vendored shared-CMS files/fonts match their release-manifest SHA-256 hashes.
- Desktop/mobile light/dark captures were inspected for admin/login, editor,
  review and preview. Screenshots are ignored fixture artifacts, not public assets.

The first concurrent unit/build/browser attempt failed through Vite cache/module
runner invalidation, not a remote backend failure. Sequential reruns passed; the
browser suite now has the test-only isolated optimizer cache described above.
