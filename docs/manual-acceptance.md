# Manual acceptance

Snapshot `c2a92c8939ee9388edd9694df3d04d0000744dee955479ffe10b4519f56d56be`. Follow the [recording procedure](local-operations.md).

## Round 1. Identity and authority

- [ ] [CORE-001](portfolio.md) Introduce Anya, establish competence, show creative work, then offer contact.
- [ ] [CORE-002](portfolio.md) Keep the voice editorial, personal, expressive, cinematic, playful and restrained.
- [ ] [CORE-004](portfolio.md) Preserve D's pearlescent art, random compositions and reflection.
- [ ] [CORE-006](portfolio.md) Apply confirmed decisions before written rules and exceptions, approved references, then observed behaviour.
- [ ] [CORE-007](portfolio.md) Interpret within the approved direction. Challenge inconsistencies. Keep public, CMS and shared component rules separate.
- [ ] [CORE-008](portfolio.md) Avoid generic cards, pills, incidental gradients, heavy trim or shadows, decorative icons, gratuitous entrances, excess instructions, forced symmetry and scroll interference. Preserve Anya's identity across shared code.

## Round 2. Type and colour

- [ ] [TYPE-002](portfolio.md) Supplied Gilda Display wordmark only. Instrument Serif Italic only for the favicon.
- [ ] [COLOR-003](portfolio.md) Reserve expressive colour for artwork, responsive navigation, Contact effect, favicon and project media.
- [ ] [STYLE-002](portfolio.md) Use named tokens. Check loaded faces, computed styles, contrast, visual changes and exceptions.

## Round 3. Layout and responsive behaviour

- [ ] [GRID-005](portfolio.md) Use 4, 8, 16, 24, 32, 48, 64, 96 and 128px spacing steps.
- [ ] [RESP-002](portfolio.md) Reflow with content. Align structural edges exactly. Document optical offsets, usually 1 to 4px.
- [ ] [RESP-004](portfolio.md) Test 200% enlargement, long and missing content, and fallback fonts.
- [ ] [RESP-005](portfolio.md) Exercise orientation changes, open menus, safe areas and moving browser chrome.

## Round 4. Artwork and introduction

- [ ] [ART-001](portfolio.md) Keep marbled ink, textured paper and CD reflections.
- [ ] [RENDER-004](portfolio.md) Maintain seven deterministic artwork references.
- [ ] [ART-004](portfolio.md) Keep pronounced spatial curls, subtle continuous drift, varying intensity and stationary grain.
- [ ] [ART-005](portfolio.md) Ease pointer displacement over exposed artwork only.
- [ ] [ART-006](portfolio.md) Disable direct displacement on touch.
- [ ] [RENDER-003](portfolio.md) Suspend invisible rendering and adapt to performance limits.
- [ ] [ART-007](accessibility.md) Preserve the existing artwork, lettering and navigation treatment over the print. Accept the known loss of contrast in pale areas. Apply no darkening, backing or luminance constraint to the live composition or poster. Continue reporting measured contrast.
- [ ] [INTRO-001](portfolio.md) Open full bleed with immediately usable biography and navigation.
- [ ] [INTRO-006](portfolio.md) Hold for another 4% before exit. Keep the ink moving.

## Round 5. Navigation and index

- [ ] [NAV-004](portfolio.md) Change navigation colour at the paper boundary.
- [ ] [NAV-005](portfolio.md) Use one travelling 1.25px underline with descender clearance.
- [ ] [NAV-006](portfolio.md) Spring stiffness 490, damping 39. Appear in 60ms, disappear in 150ms and tolerate 100ms gaps.
- [ ] [NAV-009](portfolio.md) Allow keyboard disclosure and safe diagonal pointer travel.
- [ ] [NAV-010](portfolio.md) Open in 220ms and close in 150ms with `cubic-bezier(.25,.55,.4,1)`. Track the moving edge with the lower rule.
- [ ] [NAV-014](portfolio.md) Use a reversible 320ms wipe with `cubic-bezier(.45,0,.55,1)`.
- [ ] [NAV-015](portfolio.md) Respect native browser Back, focus return and Escape.

## Round 6. Selected work and projects

- [ ] [WORK-008](projects.md) Give the entire story one native title link. Its dotted underline becomes solid on hover or visible focus. Keep a separate focus outline. A tap opens the project.
- [ ] [WORK-009](projects.md) Stills remain stationary. On eligible desktops, silently loop the visible lead film without controls. Only one preview can play.
- [ ] [WORK-010](projects.md) Hovering a film or focusing its link by keyboard transfers playback. Retain the last frame and resume there on return. Crossing a gap preserves the selection. Pause offscreen or in a hidden tab. Ignore late playback from a previous selection.
- [ ] [PROJECT-014](projects.md) Show one visible H1. If the first block is a photo or film, show it first with its caption. Otherwise lead with the H1. Merge an identical opening title at the title position, retaining inline links. Preserve the remaining authored order.
- [ ] [PROJECT-015](projects.md) Show the publishing category and any supplied role, client or organisation, and production year. Separate present credit fields with middle dots. Omit empty fields. Keep the category and article available for publications that predate project details.
- [ ] [PROJECT-016](projects.md) Give the title, prose and all media containers identical left and right edges, capped at 1056px. No separate character limit on line length. At 1440px the column starts at 192px. At 390px it starts at 16px and spans 358px.
- [ ] [PROJECT-017](projects.md) Use the spacing table below. Title gaps take priority next to the title group.
- [ ] [PROJECT-018](projects.md) Use upright Source Serif 4 at 400. Desktop and phone sizes: H1 44px and 32px, H2 24px and 22px. Paragraphs use 18px, 1.625 leading and left alignment. Use Inter at 16px for category and metadata and 14px for captions and documentary credits.
- [ ] [MEDIA-019](projects.md) Keep natural proportions and square corners. Preserve original uploads. Only the specified uploads receive crops or opening overrides.
- [ ] [MEDIA-022](projects.md) Constrain tall photographs to 85% of the viewport. Centre smaller originals without enlarging them to fill the column. Defer lightbox interaction.
- [ ] [MEDIA-023](projects.md) Keep visible captions distinct from descriptions. Require meaningful image alt text unless the editor explicitly marks the placement decorative. Decorative alt is empty.
- [ ] [MEDIA-020](projects.md) Key exceptions by upload ID in `film-presentation.server.ts`. Aqualung starts at 6.15s with a custom still and centred 1920 × 816 crop. Love, Birds uses a 1920 × 1008 crop, trimming 42px above and 30px below until 214 seconds and 5 frames at 24fps. The Huji Motion starts at 0.64s and SSMU Open Air Cinema at 4.72s, each with a custom still. Fullscreen shows the complete picture. Allow seeking to zero.
- [ ] [MEDIA-021](projects.md) Fit the inline film and controls below the sticky header. Account for the [player's second row](film-player.md) on narrow embeds. Centre a height-constrained crop within its full-width figure.

## Round 7. Film playback

- [ ] [PLAYER-001](film-player.md) Autoplay only a film that opens the article, muted, inline and visible. With reduced motion or Save-Data wait for Play. All later films require deliberate playback.
- [ ] [PLAYER-002](film-player.md) Pause offscreen or in a hidden document. Resume an automatically suspended opening only if the viewer has neither paused it nor chosen another film.
- [ ] [PLAYER-004](film-player.md) Start muted. Remember intentional audio changes within this project, resetting on a fresh visit.
- [ ] [PLAYER-009](film-player.md) Click or tap the picture to toggle. Show a centred play affordance when waiting for deliberate playback.
- [ ] [PLAYER-007](film-player.md) Use a 48px row or two 44px rows, 24px icons, 44px minimum targets, a 1px timeline, 9px square playhead and 14px Inter time.
- [ ] [PLAYER-010](film-player.md) Outline the hover position, fill on selection and shrink the previous square over 150ms. Drag a single playhead. Touch seeks directly.
- [ ] [PLAYER-011](film-player.md) Place a small Inter timestamp above the hover position.
- [ ] [PLAYER-012](film-player.md) Morph play/pause and turn settings over 150ms. Make changes immediate with reduced motion.
- [ ] [PLAYER-013](film-player.md) Fit the complete original in fullscreen and overlay white controls on a black bottom strip. While captions are on, reserve space for the strip to keep bottom cues visible.
- [ ] [PLAYER-014](film-player.md) Hide fullscreen controls after 2.5s idle while playing. Reveal on pointer, tap or key activity. Keep visible during pause, seeking, menu use and keyboard focus.
- [ ] [PLAYER-015](film-player.md) Keep the video, time, audio, selection, document position and focus through fullscreen. If the poster button has disappeared, return focus to Play/Pause.
- [ ] [PLAYER-020](film-player.md) Scope Space/K, Left/Right (5s), M, F, Escape and Home/End to the player. Preserve native button and quality-menu keyboard behaviour.
- [ ] [PLAYER-019](film-player.md) Show one concise failure with Retry below the affected film. Keep the article, poster and playhead.
- [ ] [PLAYER-021](film-player.md) Accept one authored WebVTT caption or subtitle track per film placement. Only expose the CC action for an available track. If it fails to load, keep the film playing and return focus from CC to Play/Pause.
- [ ] [PLAYER-022](film-player.md) When supplied, place the plain-text transcript in a native disclosure beneath the documentary caption.
- [ ] [PLAYER-023](film-player.md) Keep generic controls in the canonical player. Anya owns playback policy, crops, editorial typography, publishing and spacing.

## Round 8. Contact, résumé and footer

- [ ] [CONTACT-001](contact.md) Close with a black paragraph on white, generous space and inline links. Omit a visible heading, form, social icons and call-to-action buttons.
- [ ] [CONTACT-002](contact.md) Centre the paragraph in at least the stable viewport height minus the actual sticky header and visible footer. Let the page grow and scroll when needed.
- [ ] [CONTACT-003](contact.md) Match the biography's grid and 1200px cap. Use upright Source Serif 4 at 400, automatic optical sizing, unit leading and the same responsive scale with 36px phone and 64px desktop references.
- [ ] [CONTACT-004](contact.md) Left-align both biography and Contact below 640px. Justify both at wider sizes where readable. This refines `TYPE-005` and replaces the 352px threshold.
- [ ] [CONTACT-011](contact.md) Keep the black letters stationary and legible. Pink and violet impressions follow the pointer.
- [ ] [CONTACT-012](contact.md) Limit each colour's displacement to 6px. Settle within 520ms of the last movement. Violet lingers slightly longer.
- [ ] [CONTACT-013](contact.md) Respond only to deliberate pointer movement near text. Ignore idle time, page entry, scrolling, dragging and text selection. Clear impressions when the page becomes hidden.
- [ ] [CONTACT-014](contact.md) Use static text for touch, keyboard-only interaction, reduced motion and forced colours. Keep decorative copies out of the accessibility tree and preserve selection, links and focus.
- [ ] [RESUME-005](contact.md) Distinguish an unpublished résumé from a temporary failure, including changes between lookup and delivery. Explain each on white and link to `/#contact`. Offer Retry only for temporary failures.
- [ ] [RESUME-003](contact.md) Link “résumé”. Explain the PDF download in an accessible description. Omit visible format labels and icons.
- [ ] [FOOTER-001](contact.md) Show the credit below Contact on the homepage only, starting at 1024px. Keep the project ending in `PROJECT-024`.
- [ ] [FOOTER-003](contact.md) Centre 14px medium Inter horizontally and vertically in a 44px-high target. Keep the background white and omit a border. Account for the full height in `CONTACT-002`.

## Round 9. Public interactions

- [ ] [MOTION-001](interactions.md) Use motion to explain a change, track input or animate the commissioned artwork. Omit generic entrances, staggered reveals and decorative transitions.
- [ ] [MOTION-003](interactions.md) Use the four durations below. Keep the header spring at 490/39, its gap tolerance at 100ms and the Contact ink lifetime at 520ms.
- [ ] [MOTION-004](interactions.md) Reverse interrupted feedback from the displayed frame. Keep the moving menu edge and its rule together.
- [ ] [MOTION-005](interactions.md) Respond to live reduced-motion changes immediately. Preserve the reading position, focus and deliberate playback. Re-enabling motion must not replay a completed opening.
- [ ] [LINK-001](interactions.md) Use dotted underlines at rest in the biography, Contact, project prose and featured titles. Keep spaces between adjacent biography links outside the underlines. Join the dots on hover or visible focus.
- [ ] [LINK-005](interactions.md) Draw plain underlines left to right and retract towards the right. Use the text colour throughout.
- [ ] [LINK-006](interactions.md) Keep visited links visually consistent and use standard cursors.
- [ ] [LINK-007](interactions.md) Open external destinations in the same tab by default. Preserve modifier clicks, context menus and native email handling.
- [ ] [FOCUS-001](interactions.md) Show an immediate 2px solid foreground outline independently of underline animation.
- [ ] [FOCUS-002](interactions.md) Use 4px offset on editorial and standalone links, 3px in directories and 6px in the header. Keep the credit outline around the text inside its 44px target. [ACCESS-004](accessibility.md) permits a closer outline on tightly set inline links to prevent overlap.
- [ ] [FOCUS-003](interactions.md) Outline only the featured title. Keep the whole story clickable.
- [ ] [INTERACT-004](interactions.md) On Back, restore the originating directory, biography or featured link, scroll position and artwork where available. Preserve browser history.
- [ ] [INTERACT-008](interactions.md) Hybrid desktops start with stills. Deliberate mouse, trackpad or keyboard input enables eligible previews. Touch returns to stills and follows the link in one tap.
- [ ] [INTERACT-009](interactions.md) Give standalone controls at least 44 × 44 CSS pixels. Keep links within sentences at their natural size.

## Round 10. Accessibility and recovery

- [ ] [ACCESS-001](accessibility.md) Target WCAG 2.2 AA on public pages. Retain the stricter 44 × 44px minimum for standalone actions and existing motion rules. Document the exceptions below and their impact. Make no claim of full conformance.
- [ ] [ACCESS-024](accessibility.md) Block release for inaccessible navigation, keyboard traps, obstructed focus, unreadable essential text, missing required alternatives and unrecoverable critical actions outside the approved exceptions. Record subjective refinements separately. Further exceptions require explicit owner approval.
- [ ] [ACCESS-003](accessibility.md) Outside that exception, require at least 4.5:1 for normal text and 3:1 for large text and meaningful interface graphics against adjacent colours. Pale decorative rules may remain where they carry no information by themselves.
- [ ] [ACCESS-004](accessibility.md) Preserve editorial type, leading and wrapping. Where an inline link's focus outline crosses adjacent text, draw it closer to the letters on each line. Keep the immediate 2px outline distinct from the underline. Retain `FOCUS-002` elsewhere.
- [ ] [ACCESS-006](accessibility.md) Reveal the entire focused control and its outline, including inside long menus and below sticky headers. Preserve the surrounding scroll position where possible.
- [ ] [ACCESS-007](accessibility.md) Keep the existing artwork without a separate pause control. Retain the static system reduced-motion path, live preference changes and suspension when hidden.
- [ ] [ACCESS-008](accessibility.md) Add no public motion toggle for automatic homepage previews. Retain the existing stills policy for reduced motion, Save-Data, touch and narrower screens. Keep deliberate project playback available.
- [ ] [ACCESS-010](accessibility.md) Authored film captions remain optional, including for meaningful sound and speech. Preserve validation and playback of supplied tracks under `PLAYER-021`.
- [ ] [ACCESS-011](accessibility.md) Film transcripts and visual descriptions remain optional. Preserve supplied transcripts under `PLAYER-022`. Keep meaningful alt text mandatory for non-decorative stills under `MEDIA-023`.
- [ ] [ACCESS-012](accessibility.md) Hide decorative art, wordmark and duplicate lettering from assistive technology. Expose the textual homepage H1 and real links once.
- [ ] [ACCESS-020](accessibility.md) Announce useful loading and recovery updates politely and important failures promptly. Avoid routine animation announcements and duplicate messages. Background updates preserve focus.
- [ ] [ACCESS-021](accessibility.md) Honour forced colours and high-contrast settings. Preserve system foreground, background, recognisable links, visible focus and usable controls. Suppress decorative artwork and ink when they interfere.
- [ ] [ACCESS-022](accessibility.md) Test 200% text enlargement and 400% zoom from 1280px, equivalent to a 320 CSS pixel layout width. Include full Contact copy, long titles, open menus and film controls. Allow vertical growth without reducing type or losing content or actions.
- [ ] [ACCESS-023](accessibility.md) Keep server-rendered reading, images, project pages, native navigation, Contact, downloads, existing disclosures, static art and browser-supported native film controls usable without scripts. No parallel implementation is required for custom players, streaming adapters, previews, interactive artwork or animated menus.

## Round 11. CMS and editorial experience

- [ ] [CMS-001](cms-requirements.md) Retain the [shared workspace](shared-workspace.md), compact masthead, monochrome square controls and Red Hat Display and Text. Keep Anya's public visual language inside content previews.
- [ ] [CMS-003](cms-requirements.md) Use 28px medium page headings, 18px medium section headings, 16px body and input text, 14px semibold field labels and 12px uppercase semibold action labels. Use shared gutters. Standalone targets measure at least 44 × 44px, or 48 × 48px for coarse pointers.
- [ ] [CMS-004](cms-requirements.md) Give immediate feedback and restrained hover and focus cues. Omit decorative motion and entrances. Keep animated portfolio artwork out of the workspace controls.
- [ ] [CMS-015](cms-requirements.md) Before publishing the homepage, list changed sections and material consequences. Offer Publish changes and Cancel. A full preview is optional. Publish only the reviewed changes.
- [ ] [CMS-016](cms-requirements.md) Provide private desktop and mobile previews of the current homepage using public typography, artwork, layout and content rules. Hold the artwork composition stable while editing. Keep editor controls outside the preview.
- [ ] [CMS-026](cms-requirements.md) Preview the private project at desktop and mobile widths using the public layout, opening order, credits, captions, crop exceptions and actual player. Keep temporary private media access separate from public delivery.
- [ ] [CMS-017](cms-requirements.md) Offer three ordered placements. Show each selected project's title, category, available preview and effective lead or supporting position. Support accessible reordering and removal. Keep excerpts in Projects and optional placement labels on Homepage.
- [ ] [CMS-018](cms-requirements.md) Retain unavailable selections in place until changed. Explain the public omission and show which available project leads. Allow replacement and removal. A republished project can reclaim its saved position. Distinguish a failed lookup from confirmed withdrawal.
- [ ] [CMS-019](cms-requirements.md) Keep plain Contact copy, separate destination fields, recognised link words and a live preview. Identify missing required words immediately and explain how to correct the text.
- [ ] [CMS-020](cms-requirements.md) Publish the first verified PDF and the reviewed Contact changes together. Apply `RESUME-004` to supplied and custom copy. Preserve unrelated private edits and their previous public values. A failed or cancelled change must leave both public items unchanged.
- [ ] [CMS-022](cms-requirements.md) Offer “Unpublish résumé” with confirmation. Review custom wording before withdrawal and adapt the supplied sentence automatically. Remove the public download and link together. Keep the PDF privately in Media.
- [ ] [CMS-024](cms-requirements.md) Show title and category prominently. Group role, organisation, year and homepage excerpt under Project details. Show useful existing values in the collapsed summary.
- [ ] [CMS-027](cms-requirements.md) Before publishing, show the title, category, public address, media readiness and impact on Selected work and biography links. Include automatic destinations. Separate blocking errors from suggestions.
- [ ] [CMS-028](cms-requirements.md) Keep Film accessibility as a secondary disclosure with brief guidance. Validate supplied tracks and text. Omitted film captions and transcripts require no warning badge, acknowledgement or publication block. Preserve `MEDIA-023` for stills.
- [ ] [CMS-029](cms-requirements.md) Keep Media as the central library. Support search, filtering, inspection, usage information and project reuse. Explain privacy, processing and availability using recognisable labels. Keep storage identifiers secondary.
- [ ] [CMS-030](cms-requirements.md) Replace only the selected placement. Preserve its caption, other uses, history and originals. Prompt the editor to review the replacement's image description or film text.
- [ ] [CMS-031](cms-requirements.md) Preserve resumable film uploads and accurate progress. Distinguish Uploading, Processing, Ready to preview, Ready to publish and Failed or interrupted. Keep unrelated editing available when safe.
- [ ] [CMS-032](cms-requirements.md) Review the exact item and consequences before permanent deletion. Require explicit unpublication before project deletion. Keep uploaded files when deleting a project. Protect files used by drafts, history or publications, including new homepage drafts and revisions.
- [ ] [CMS-033](cms-requirements.md) Pause publication on a conflict or uncertain save. Preserve local edits. Offer a downloadable recovery copy and a separate view of the latest saved version. Prevent silent overwrites.
- [ ] [CMS-034](cms-requirements.md) Support ordinary editing and publication from 320px. Stack details and wrap actions without clipping controls or losing keyboard or touch access.
- [ ] [CMS-035](cms-requirements.md) Target WCAG 2.2 AA for the CMS with no public artistic exceptions for editor controls. Require keyboard access, visible focus, accessible dialogs and labels, appropriate announcements, high contrast, reduced motion and non-drag alternatives for keyboard and touch.
- [ ] [CMS-036](cms-requirements.md) Keep concise status and recovery text next to the affected task. Retain critical errors until resolved or addressed. Explain disabled actions and give an actionable next step.

## Round 12. Verification and governance

- [ ] [VERIFY-004](verification.md) PRODUCT owns intent. DESIGN owns shared conventions. Component specifications own acceptance criteria. The registry owns identity and relationships. Generate coverage and review lists. Keep decision authority in AGENTS. Enforce mechanical rules in code.
- [ ] [VERIFY-005](verification.md) Automate measurable behaviour at the lowest practical layer. Use database tests for persistence, browsers for layout, and real synthetic media for playback.
- [ ] [VERIFY-006](verification.md) Assert observable outcomes. Reserve structural checks for contracts such as shared source integrity. An annotation alone supplies no evidence.
- [ ] [VERIFY-007](verification.md) Show that each reproducible defect fails before the fix and passes afterwards. Keep the regression. Demonstrate each new enforcement rule against a violation where practical.
- [ ] [VERIFY-008](verification.md) Reuse deterministic, isolated fixtures for typical, extreme, empty, unavailable, withdrawn, conflicting, and failed content. Use synthetic or authorised local material.
- [ ] [VERIFY-010](verification.md) Check 200% text size, 400% equivalent zoom, fallback fonts, short landscapes, rotation, safe areas, and extreme content. Keep every action reachable and visible.
- [ ] [VERIFY-011](verification.md) Run compatible automated checks in Chromium. Exercise critical navigation, layout, editing, and media in WebKit and critical navigation, keyboard, and layout in Firefox. Check iOS, Android, and hybrid input on physical devices.
- [ ] [VERIFY-012](verification.md) Gate release on reviewed baselines for homepage states, navigation, selected work, directory, projects, player, Contact, loading, empty and error states, and CMS workflows.
- [ ] [VERIFY-013](verification.md) Capture 390px, 768px, and 1440px references. Add 320px, 640px, 1024px, or wider references for meaningful differences. Use geometry assertions at other boundaries.
- [ ] [VERIFY-014](verification.md) Pin the environment, browser, fonts, fixtures, and scale. Measure repeated renders before setting local tolerances. Assert geometry and colours independently. A failed check cannot justify widening a tolerance.
- [ ] [VERIFY-021](verification.md) Audit representative public and CMS states automatically. Also check keyboard, names, contrast, focus geometry, and screen readers. Separate public and editor policies.
- [ ] [VERIFY-025](verification.md) Target public 75th percentile LCP ≤ 2.5s, INP ≤ 200ms, and CLS ≤ 0.1 with sufficient field data. Establish separate public and CMS lab budgets after measuring repeated runs on recorded hardware, software, workload, and rendering mode.
- [ ] [VERIFY-015](verification.md) Keep all seven artwork references. Fix the seed, time, viewport, resolution, scroll, and pointer for comparisons. Exercise randomness, live motion, GPU, and fallback separately.
- [ ] [VERIFY-016](verification.md) Obtain owner approval for new and changed baselines with paired captures, affected IDs, and reasons. Routine verification must never replace a baseline.
- [ ] [VERIFY-031](verification.md) Require independent review of material visual, shared, publishing, persistence, migration, permission, private delivery, and verification changes. Ask for a concrete failure case and supporting evidence.
- [ ] [VERIFY-032](verification.md) Agents may implement approved decisions and correct regressions. Obtain owner approval before changing direction, interaction models, editorial ownership, architecture, requirement lifecycle, exceptions, baselines, or release rules.
- [ ] [VERIFY-017](verification.md) Check initial, intermediate, reversed, interrupted, and settled motion. Control time or progress where possible. Record perceived timing for human review.
- [ ] [VERIFY-018](verification.md) Verify keyboard, pointer, and touch separately and during input changes. Include focus, cancellation, Escape priority, native modifiers, and Back.
- [ ] [VERIFY-020](verification.md) Map canonical ownership, consumers, flags, and verification commands. Verify affected sites and relevant unaffected consumers. Check byte identity for shared copies.
- [ ] [VERIFY-022](verification.md) Limit exceptions to their recorded criterion, surface, and state. Record impact, decision, approval, and reconsideration conditions. Continue measuring accepted limitations.
- [ ] [VERIFY-023](verification.md) Block release on publication, access, withdrawal, recovery, deletion, or compatibility failures. Check permitted transitions in editor journeys, APIs, and database calls. Require [committed film delivery](work-publishing.md#committed-film-delivery-verify-023) for every public playback request, including during failed cleanup.
- [ ] [VERIFY-026](verification.md) Target 60fps on capable desktops. Measure frame times, sustained rendering, startup, scrolling, and resource use. Verify adaptive resolution, suspension, and context recovery. Separate software rendering from physical GPU evidence.
- [ ] [VERIFY-027](verification.md) Preserve initial failures and distinguish flaky, failed, skipped, blocked, and passed results. Quarantine requires cause, owner, substitute evidence, and expiry. Keep privacy and integrity checks mandatory.
- [ ] [VERIFY-034](verification.md) Generate the outstanding checklist by surface. Record reviewer, revision, environment, result, and evidence separately. Invalidate acceptance after relevant changes.
- [ ] [VERIFY-030](verification.md) Derive release eligibility. Block failed, flaky, missing, or skipped required evidence, unapproved differences, exceeded budgets, incompatible rollbacks, unresolved safety or accessibility defects, and pending approvals. Only scoped approved alternatives can satisfy a missing check.
- [ ] [VERIFY-028](verification.md) Inventory eligible files including unexecuted sources. Separate Node, browser, and requirement coverage. Establish repeatable baselines and require justification for reductions.
- [ ] [VERIFY-029](verification.md) Run focused development checks, then local diagnostics, unit and database tests, and an offline build. Isolate CI jobs for browser, player, accessibility, visual, and traceability checks. Verify compatibility, concurrency, and human acceptance before release. Verify the live revision after an authorised deployment.
