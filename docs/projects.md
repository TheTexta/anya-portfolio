# Selected work and project pages

Round 6 covers the public homepage E, `/work/[slug]` and the editor fields
that supply them. Each ID ends in the interview question number. The desktop
and mobile [project](https://www.figma.com/design/P5gauYoTKwX8KMVYytOVHu/Anyas-site?node-id=50-394)
[frames](https://www.figma.com/design/P5gauYoTKwX8KMVYytOVHu/Anyas-site?node-id=50-345)
show the opening film. The confirmed title, margins and paragraph width
supersede those frames.

## Selected work

| ID | Requirement |
|---|---|
| WORK-001 | Curate at most three published projects. Preserve slot order and reject duplicates. |
| WORK-002 | At 1024px and above, put a vertically centred caption on the left and media on the right. Divide remaining width 40:60 after a 48px gutter. At smaller sizes, place the media first with 16px before its caption. |
| WORK-003 | Promote the first available selection. Keep published selections visible when optional project details are absent. Leave out empty or withdrawn slots. Omit an empty section. A single supporting project spans the row. Keep the full published directory independent. |
| WORK-004 | Two supporting stills share visible height. Divide space after a 24px gap in proportion to their visible width-to-height ratios. Stack if either is portrait, the larger ratio exceeds twice the smaller, less than 576px is available or either still is absent. |
| WORK-005 | Show title and category on every story. Add available media and excerpt to the lead. Show supporting excerpts only without media. |
| WORK-006 | Use the project's published homepage excerpt, otherwise the first sentence of its paragraph text. Exclude headings and captions. Clamp visually at four lines. Omit absent copy. |
| WORK-007 | Use the publishing category unless the editor supplies a placement label of up to 40 characters. Clearing the label restores the category. Existing nonempty labels stay explicit. |
| WORK-008 | Give the entire story one native title link. Its dotted underline becomes solid on hover or visible focus. Keep a separate focus outline. A tap opens the project. |
| WORK-009 | Stills remain stationary. On eligible desktops, silently loop the visible lead film without controls. Only one preview can play. |
| WORK-010 | Hovering a film or focusing its link by keyboard transfers playback. Retain the last frame and resume there on return. Crossing a gap preserves the selection. Pause offscreen or in a hidden tab. Ignore late playback from a previous selection. |
| WORK-011 | Prefer stills on touch, below 1024px, with reduced motion or Save-Data, and when playback is unsupported. Recheck eligibility when preferences change. |
| WORK-012 | Prioritise the lead poster. Reserve space before decoding. Prepare the lead film first and supporting openings near the section. Buffer one opening segment for inactive HLS previews where the adapter controls loading. Native HLS controls its own preload. |
| WORK-013 | A failed film leaves its still. On poster failure try another image from the project, then fall back to text. Recalculate the layout without empty frames. |

The editorial column caps at 1200px. Leave 32px before Selected work on
phones, 48px on tablets and 64px on desktop. Separate project groups by
48px below desktop and 64px on desktop. Leave 64px before the directory
below desktop and 96px on desktop. Round featured previews by 8px.

## Project composition

| ID | Requirement |
|---|---|
| PROJECT-014 | Show one visible H1. If the first block is a photo or film, show it first with its caption. Otherwise lead with the H1. Merge an identical opening title at the title position, retaining inline links. Preserve the remaining authored order. |
| PROJECT-015 | Show the publishing category and any supplied role, client or organisation, and production year. Separate present credit fields with middle dots. Omit empty fields. Keep the category and article available for publications that predate project details. |
| PROJECT-016 | Give the title, prose and all media containers identical left and right edges, capped at 1056px. No separate character limit on line length. At 1440px the column starts at 192px. At 390px it starts at 16px and spans 358px. |
| PROJECT-017 | Use the spacing table below. Title gaps take priority next to the title group. |
| PROJECT-018 | Use upright Source Serif 4 at 400. Desktop and phone sizes: H1 44px and 32px, H2 24px and 22px. Paragraphs use 18px, 1.625 leading and left alignment. Use Inter at 16px for category and metadata and 14px for captions and documentary credits. |
| MEDIA-019 | Keep natural proportions and square corners. Preserve original uploads. Only the specified uploads receive crops or opening overrides. |
| MEDIA-020 | Key exceptions by upload ID in `film-presentation.server.ts`. Aqualung starts at 6.15s with a custom still and centred 1920 × 816 crop. Love, Birds uses a 1920 × 1008 crop, trimming 42px above and 30px below until 214 seconds and 5 frames at 24fps. The Huji Motion starts at 0.64s and SSMU Open Air Cinema at 4.72s, each with a custom still. Fullscreen shows the complete picture. Allow seeking to zero. |
| MEDIA-021 | Fit the inline film and controls below the sticky header. Account for the [player's second row](film-player.md) on narrow embeds. Centre a height-constrained crop within its full-width figure. |
| MEDIA-022 | Constrain tall photographs to 85% of the viewport. Centre smaller originals without enlarging them to fill the column. Defer lightbox interaction. |
| MEDIA-023 | Keep visible captions distinct from descriptions. Require meaningful image alt text unless the editor explicitly marks the placement decorative. Decorative alt is empty. |
| PROJECT-024 | End published articles with **All projects** linking to `/#all-projects`. |
| PROJECT-025 | Use immediate native page links, browser history and keyboard navigation. No entrance transition. |

### PROJECT-017 spacing

All values are CSS pixels at the default text size. Use relative units to
support text enlargement.

| Between | Phone | Tablet ≥640 | Desktop ≥1024 |
|---|---:|---:|---:|
| Header and content | 32 | 48 | 64 |
| Opening media and title | 24 | 32 | 32 |
| Title and category | 8 | 8 | 8 |
| Metadata and article | 24 | 32 | 32 |
| Paragraphs | 24 | 24 | 24 |
| Previous block and H2 | 32 | 48 | 48 |
| H2 and paragraph | 16 | 16 | 16 |
| Text and media, or adjacent media | 32 | 32 | 48 |
| Picture or controls and caption | 8 | 8 | 8 |
| Article end | 64 | 64 | 96 |

## Editor and publication

The preview uses private URLs. [CMS-026](cms-requirements.md#projects-and-previews) requires
the public layout and player within a private preview. Project details follow
the post through saves, history, restoration and publication. The homepage
stores only the ordered selections and optional labels. See
[release order](work-publishing.md#project-details-and-release-order) before
changing readers or writers.
