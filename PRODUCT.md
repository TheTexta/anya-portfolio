# Anya portfolio

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Astro, TypeScript, Tailwind CSS, and npm. The public index uses Motion for disclosures and the header underline. ProseMirror supports the biography editor; the blog uses browser-only BlockNote. Vercel server routes connect the CMS to Supabase Auth/Postgres, R2 and the shared video service.

## Product Purpose

Introduce Anya Kasuri first. Establish her professional competence through her
creative work and give visitors a direct way to offer opportunities. The
[requirements register](docs/design-coverage.md) distinguishes approved decisions
from changes already available in the local build.

## Capabilities and Constraints

- Preserve the supplied introductory paragraph as the initial content and CMS-disabled fallback. Approved site editors may subsequently edit it through `/admin`.
- Open with full-bleed marbling behind the navigation and biography. Native scrolling pulls the print back into the [portfolio Figma frame](https://www.figma.com/design/P5gauYoTKwX8KMVYytOVHu/Anyas-site?node-id=0-1) while the ink moves independently. Reduced motion starts in the frame.
- Link biography phrases to a specific published project, the newest publication in a chosen category, or a custom URL. Keep unavailable projects as plain text.
- Dotted underlines identify biography links at rest. On hover or visible focus, the dots widen until they meet. Plain links outside the three header actions draw a line from the left. Keyboard focus shows an outline.
- `CORE-001` through `CORE-008`: E is the sole homepage. Keep the pearlescent marbling and editorial project layout. Old variant URLs render E, including native links and the permanent directory. Keep Projects as the trigger throughout.
- `ART-001` through `RENDER-004`: Keep one composition during interaction. Preserve it on history return where possible. From 640px, scrolling reveals the inverted wordmark and reflection. Keep the introduction static and framed without scripts or with reduced motion. Preserve the artwork despite local contrast shortfalls (`ART-007`).
- The homepage name is a centred Source Serif 4 home link inside the H1 in a sticky, borderless header. The biography and inline links use upright Source Serif 4 in white. The shared admin workspace uses Red Hat Text and Display with system, light and dark themes.
- Homepage owns the biography and links, Selected work placements, Contact, résumé and category order. Projects owns the ordered text, images and films in each project. Publishing is explicit and requires site-specific editor access.
- The homepage and `/work/` pages share the header, Projects dropdown and full-screen mobile menu. Both menus list published posts by category. On project pages the name links home. Videos use the project-scoped integration with the shared video backend, and public readers do not load the authoring editor.
- `NAV-001` through `INDEX-005`: Hover opens a temporary desktop menu; click pins it. Scrolling the underlying page closes only a temporary menu. Below 1024px, opening the sheet makes the background inert. Preserve native disclosure, keyboard navigation and Back. Order projects by CMS category, newest publication first. Distinguish an empty catalogue from an outage.
- `WORK-001` through `WORK-013`: Homepage editors choose up to three distinct published projects. The first available project leads Selected work. Empty selections take no space. Editors can override the category label for a placement. Each story links directly to the project. The permanent index lists published projects independently of selections.
- `PROJECT-014` through `PROJECT-018`: A project starts with its first authored photo or film when present at the beginning. Otherwise the title comes first. Show one title, the publishing category and any supplied credits. The project owns its optional homepage excerpt, role, organisation and year. Drafts and restores stay private until publication.
- `MEDIA-019` through `MEDIA-023`: Keep authored order, captions and image descriptions. Only explicit decoration permits an empty image description. Preserve complete originals and permit seeking to zero.
- `PROJECT-024` and `PROJECT-025`: End each project with **All projects** linking to `/#all-projects`. Keep native navigation, including browser Back and access without scripts.
- `PLAYER-001` through `PLAYER-020`: Only an opening film may autoplay, muted and visible. Start with posters under reduced motion or Save-Data. Keep one film active and remember audio preferences within the project. Stop on the final frame. Preserve playback through fullscreen and quality changes, and offer one Retry on failure. See [film player](docs/film-player.md).
- `PLAYER-021` through `PLAYER-023`: Editors can add a WebVTT track and a plain-text transcript to each film block. Publish them with the article. Keep the site's editorial policy local and opt into shared control behaviour explicitly.
- `CONTACT-001` through `CONTACT-015`: End the homepage with an editable paragraph. Require visible email and LinkedIn links before publication. Use native email and same-tab LinkedIn navigation. Retire the public photo trail and retain its assets and records.
- `RESUME-001` through `RESUME-005`: Offer a direct download only for a published, verified PDF. The supplied paragraph adapts automatically. Custom copy must place the résumé link explicitly when a PDF is published. Distinguish an unpublished résumé from a temporary failure.
- `FOOTER-001` through `FOOTER-004`: Credit [Designed by dextery.dev](https://dextery.dev/) on the desktop homepage only. See [Contact and downloads](docs/contact.md).
- `MOTION-001` through `MOTION-007`: Show content as soon as it is available. Respect changes to motion preferences and visibility without restarting the opening or interrupting deliberate playback.
- `LINK-001` through `LINK-007` and `FOCUS-001` through `FOCUS-005`: Preserve native links and shortcuts. Keep keyboard focus visible, separate from link feedback.
- `INTERACT-001` through `INTERACT-009`: Pin temporary menus with keyboard or click. Dismiss one interaction at a time. Return to the originating link on Back. Move focus with fragment navigation. On hybrid devices start with stills and preserve one-tap navigation. See [public interactions](docs/interactions.md).
- Production database, account grants, and R2/shared-delivery configuration were activated with owner approval on 2026-11-09. Application deployment and acceptance evidence are tracked in `docs/admin-cms.md`.
- The public repository is `TheTexta/anya-portfolio`; the production Vercel origin is `https://anya-portfolio-liard.vercel.app`.

## Public accessibility and recovery

See the [public requirements](docs/accessibility.md) and
[verification status](docs/design-coverage.md#round-10-accessibility-and-recovery).

- `ACCESS-001` through `ACCESS-012`, including `ART-007` for question 2: Target WCAG 2.2 AA. Keep the existing artwork, follow system motion preferences and leave film alternatives optional. Make no full conformance claim. Provide a keyboard-accessible skip link before the header and keep focus completely visible.
- `ACCESS-013` through `ACCESS-016`: During a temporary outage, retain only recently verified public biography prose from the affected record. Explain unavailable sections. Distinguish a missing project, empty catalogue and temporary failure. Offer Retry for temporary failures.
- `ACCESS-017` through `ACCESS-020`: Reserve image space using intrinsic dimensions. Preserve descriptions and captions on failure. Check résumé availability cheaply on the homepage and verify the file at publication and download. Announce useful status changes without moving focus.
- `ACCESS-021` through `ACCESS-024`: Support forced colours, enlargement and native reading and navigation without scripts. Require critical accessibility failures to be resolved before release unless explicitly excepted.

## Private editorial workspace

The [Round 11 requirements](docs/cms-requirements.md) describe the confirmed
target. The [register](docs/design-coverage.md#round-11-cms-and-editorial-experience)
identifies remaining implementation and evidence gaps.

- `CMS-001` through `CMS-012`: Keep Homepage, Projects and Media. Simplify biography editing, allow any phrase to follow a category and preserve retired preview and stills data without displaying the old controls.
- `CMS-013` through `CMS-018`: Autosave homepage drafts privately. Support revision history, accurate private previews and explicit publication after review. Preserve unavailable selections and show the effective lead.
- `CMS-019` through `CMS-022`: Publish Contact and the first verified PDF together without exposing unrelated edits. Replace a PDF independently. Confirm withdrawal and preserve the private file.
- `CMS-023` through `CMS-028`: Keep structured project writing. Distinguish saved private changes to a live project. Preview the actual public layout privately and explain homepage effects before publication.
- `CMS-029` through `CMS-036`: Retain media reuse, resumable uploads, placement-specific replacement, deletion safeguards and recovery. Support the full editing workflow from 320px and target WCAG 2.2 AA for the CMS.

## Verification and release

`VERIFY-001` through `VERIFY-034` define the [verification policy](docs/verification.md).
The [coverage report](docs/design-coverage.md) distinguishes implementation,
automated evidence, accepted limitations, and required human decisions.
Production changes require separate authorisation.

## Evidence on Hand

- Introductory copy and destinations: <https://linktr.ee/anyakasuri>.
- TVM: <https://www.tvmtelevision.com/>.
- Post-Credits: <https://www.tvmtelevision.com/post-credits>.
- McGill Wine Society: <https://www.instagram.com/mcgillwinesociety/>.
- Typeface: <https://rsms.me/inter/>.
