---
version: 1
slug: "src-pages-admin-index-astro"
primary_target: "src/pages/admin/index.astro"
related_targets:
  - "src/components/AdminEditor.astro"
  - "src/layouts/AdminLayout.astro"
  - "src/scripts/admin-editor.ts"
---

# Portfolio editor

Mode: Operate. Audience: Anya, maintaining the homepage and publishing her work without code.
Scope: protected sign-in, Homepage and Blog posts navigation, biography/link previews, résumé replacement, and ordered category controls.

## Direction contract

THESIS: Separate the two editing jobs. Homepage presents the biography and its link details first, with résumé and categories below. Blog posts opens a dedicated writing workspace.

OWN-WORLD: Shared CMS release 1.0.0 now supplies the user-requested portfolio-workspace monochrome square visual system: self-hosted Red Hat Text/Display, shared navigation and system/light/dark tokens. This applies only under the admin `.cms` boundary; preserve public Inter/Source Serif styling. Inputs and actions have explicit labels and keyboard focus; primary buttons and form fields have 44px minimum heights. Inline linked phrases retain the paragraph's natural line boxes.

STORY: Sign in, rewrite text, select words to link, adjust the selected link's preview, inspect an inline preview, then explicitly publish. Errors retain edits and explain recovery.

FIRST VIEWPORT: Shared workspace navigation precedes a compact title/action header and publication status. Paragraph tools and text own the wider desktop column; the selected link's fields and preview occupy the adjacent narrower column. At phone widths they stack in that reading order. Posts retain their writing workflow with library reuse, block navigation/reordering, private device-width content previews, publication review and plain-text revision comparison.

FORM: User-pinned simple editor in the established visual world; no new visual identity or concept tournament. seed: none (unavailable).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.

## Boundaries and states

The CMS-disabled state is a setup message, never a bypass. Handle absent selection, no links, invalid destinations, upload validation/failure, session expiry, publishing, revision conflict, and success. See `docs/admin-cms.md` and `docs/work-publishing.md` for the two publishing workflows.
