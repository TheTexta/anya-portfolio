---
name: Anya Kasuri
description: A marbled Gilda Display wordmark behind white Source Serif 4 prose, framed by Inter navigation.
colors:
  ink: "#000000"
  directory-rule: "#b9b6bf"
  panel-rule: "#e3e1e5"
  black: "#000000"
  white: "#ffffff"
  plum: "#280a20"
  disc-pearl: "#fffaff"
  disc-violet-fringe: "#d5beff80"
  disc-rose-fringe: "#ffbedb80"
typography:
  name:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontSize: "1.5rem"
    fontWeight: 400
  name-sm:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontSize: "1.375rem"
    fontWeight: 400
  work-label:
    fontFamily: '"Inter Variable", sans-serif'
    fontSize: "1rem"
    fontWeight: 500
  feature:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontSize: "clamp(2.75rem, 4.445vw, 4rem)"
    fontWeight: 400
    lineHeight: 1.04
  feature-md:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontSize: "clamp(2.25rem, 5vw, 3rem)"
    fontWeight: 400
    lineHeight: 1.04
  feature-sm:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontSize: "clamp(1.75rem, 9.23vw, 2.25rem)"
    fontWeight: 400
    lineHeight: 1.05
  supporting:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontSize: "var(--project-heading)"
    fontWeight: 400
    lineHeight: 1.04
  introduction:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontStyle: normal
    fontSize: "4rem"
    fontWeight: 400
    lineHeight: 1
  introduction-sm:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontStyle: normal
    fontSize: "2.25rem"
    fontWeight: 400
    lineHeight: 1
  form-value:
    fontFamily: '"Inter Variable", sans-serif'
    fontSize: "1rem"
    fontWeight: 400
  post-body:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.625
  player-time:
    fontFamily: '"Inter Variable", sans-serif'
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  cms-body:
    fontFamily: '"CMS Text", system-ui, sans-serif'
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  cms-heading:
    fontFamily: '"CMS Display", "CMS Text", sans-serif'
    fontSize: "1.75rem"
    fontWeight: 500
    lineHeight: 1.2
rounded:
  artwork: "8px"
  square: "0px"
  menu-stroke: "1px"
spacing:
  "1": "0.25rem"
  "2": "0.5rem"
  "4": "1rem"
  "6": "1.5rem"
  "8": "2rem"
  "12": "3rem"
  "16": "4rem"
  "24": "6rem"
  "32": "8rem"
---

# Design System: Anya Kasuri

## Overview

The homepage pairs a white biography with Anya's name set into the marbled artwork. Underlined phrases link directly to her published work.

The [requirements register](docs/design-coverage.md) records the approved
direction and open discrepancies. The single homepage follows E and the
[project specification](docs/projects.md). Keep its editorial, cinematic
voice personal and restrained. Preserve the different visual roles of
the opening print, work, directory and closing paragraph.

## Colors

`COLOR-001` through `STYLE-002`: Black ink, white paper and 1px rules
(`#B9B6BF` for the directory, `#E3E1E5` for the panel) stay constant in
dark mode. Reserve expressive colour for media, artwork, the opening
navigation, Contact effect and favicon. Round only framed artwork and
featured previews (8px). Prefer named tokens and native Tailwind utilities.

`ART-001` through `ART-008`: Generate a fresh marbling on each visit. The
two main ink pulls vary in position, width, curl direction and strength.
Some sheets develop a third curl where the streams meet. Use `#F20E3B`,
`#FF5C8F`, `#B012C2`, `#7A1AB3` and `#FFFAFF` with fine stationary grain.
Keep the direct touch response off. `ART-007` preserves the existing ink,
reflection and lettering over the print, including pale areas. Do not darken
the artwork, constrain its luminance or add a backing behind the type.

Only the palest parts of a curl catch a brief pearly glint when they line up with the light. A faint colour fringe and fine concentric tracks are confined to that highlight. The name remaps the same pigment weights, including the scarlet lip, to its palette negative. The paper and wordmark share the reflection field. The pearly highlight maps to deep indigo inside letters. Reduced motion holds the reflection still.

Type is shadow-free at rest. Only the closing paragraph briefly splits into pink and violet impressions during pointer movement.

The biography, its links and focus outlines are white. Only the exposed
artwork reacts to the pointer. With reduced motion, WebGL draws one still
at the current composition. The fallback uses a fixed render of the shader.

## Typography

`TYPE-001` through `TYPE-005`: Use optically sized upright Source Serif 4
400 for editorial text and Inter 400/500 for controls. Reserve the supplied
Gilda Display outlines for the wordmark and Instrument Serif Italic for
the favicon. Reference desktop/phone sizes in pixels: display 64/36,
heading 44/32, subheading 24/22, body 18, interface 16, small 14.
Allow interpolation and text enlargement. Track display titles and headings
at −0.04em, subheadings, name and directory links at −0.02em, paragraphs and
controls at zero. `CONTACT-004` refines `TYPE-005`: left-align the biography
and Contact below 640px. Justify both from 640px where readable. Both
use display size and unit leading.

## Layout

`GRID-001` through `RESP-005`: Use 4, 8 and 12 columns from mobile to
tablet (640px) and desktop (1024px). Keep a 16px frame. Editorial content
uses 16px phone and 32px tablet margins and the middle ten columns on
desktop, capped at 1200px. Inset the phone biography and Contact further.
Use the spacing steps above for layout; component dimensions, type metrics
and optical corrections have their own measurements.

The homepage opens with the print filling the viewport behind the sticky navigation and centred biography. The biography scrolls immediately. On desktop, the print stays in place and pulls back into 16px side and bottom gutters. Its top edge stays flush with the 48px header once the paper has covered the navigation. As the biography scrolls out, a broad, soft CD reflection sweeps left to right inside the Anya Kasuri wordmark, using D’s split colours and concentric tracks. The sweep spans 52% of a viewport and reaches the centre as the last line clears. The original inverted marbling returns directly behind it. After another 4% the panel scrolls away. The marbling continues to curl and drift throughout the hold and exit. Scrolling up reverses the sequence. Phones scroll the print away with the biography, without the wordmark stage.

The shared header has no bottom stroke or tint. Over the homepage print, native lettering and the travelling underline sample the palette-negative image under translucent white ink. The lettering, underline and chevron turn dark at the edge of the white paper as the print recedes. The Projects dropdown’s bottom rule follows the moving edge from the first visible frame, including on reversal. The wipe continues through the header on close, stopping at the current scroll edge.

`INTRO-001` through `INTRO-008`: Begin at 112%, receding over 55% of
the viewport height. Use the complete reflection sequence from 640px.
Reduced motion and no JavaScript start framed. At 1440px the 1408 × 868px
print sits 16px below the 48px header.
The biography centres over the 1144px wordmark. Below 640px the header
is 56px tall. At 390px the framed print measures 358 × 630px with the
biography starting 32px below its top edge. Longer biographies expand it.

`NAV-001` through `NAV-016`: Projects, Anya Kasuri and Contact share a
baseline. Keep the name mathematically centred. Reduce side insets to 8px,
then reflow to two rows to preserve 8px separation. Snap the 1.25px underline
to physical pixels 2px below the baseline and clear descenders. The underline
springs between actions (stiffness 490, damping 39), appears in 60ms,
tolerates a 100ms gap and fades in place over 150ms. The full-width desktop
dropdown opens in 220ms and closes in 150ms with `cubic-bezier(.25,.55,.4,1)`.
Below 1024px use the supplied close icon and bottom Contact link in a sheet
with a 320ms reversible wipe, `cubic-bezier(.45,0,.55,1)`. Reduced motion
switches states immediately.

The Projects chevron has a 1.6px stroke at standard text size. It rotates a half-turn with the disclosure, reversing on dismissal. Reduced motion switches its direction instantly.

`WORK-001` through `WORK-008`: Selected work uses the editorial grid, capped at 1200px. At 1024px and above, split the available width 40:60 after a 48px gutter. Centre the caption vertically. Below 1024px, place the lead still above the caption. Supporting stills share a height with a 24px gutter when both fit. Stack at container widths below 576px, for portraits, when either still is absent or when one visible ratio exceeds twice the other. Use 16px medium Inter labels and upright Source Serif 4 titles and excerpts. The whole feature activates one dotted title link.

All projects and Contact use native smooth scrolling to their targets below the sticky header. Reduced motion jumps immediately.

`CONTACT-001` through `CONTACT-015`: Centre the black closing paragraph on
white. Match the biography's measure, typography and dotted links. Fill the
stable viewport below the header, reserving room for the footer. Let longer
copy expand the section. Pointer movement near the letters pulls pink and
violet impressions up to 6px per colour. Keep the black letters still.
Settle within 520ms, with violet lingering longer. Keep the paragraph static
for touch, keyboard, reduced motion and forced colours.

`RESUME-001` through `RESUME-005`: Link the word “résumé” inline. Give it
an accessible PDF download description. Unpublished and temporary failure
pages use black on white with a link to Contact. Only failures offer Retry.

`FOOTER-001` through `FOOTER-004`: From 1024px, centre “Designed by dextery.dev”
in a 44px-high link below Contact. Use 14px medium Inter on white with the
plain-link underline and no border. See [Contact, résumé and footer](docs/contact.md).

`WORK-009` through `WORK-013`: Prioritise the lead still and prepare the lead film first. On hover-capable desktops, the lead film loops silently when visible. Hover or keyboard focus transfers playback and preserves the previous frame. Crossing a gap keeps the current film playing. Suspend hidden previews. Use stills on touch, below 1024px, with reduced motion or Save-Data, and when playback fails.

`PROJECT-014` through `PROJECT-018`: Keep the site header sticky. The homepage name is the H1. On project pages it links home. The current project has `aria-current="page"` in both menus. Use one visible project H1 and black text on white. Start 32px below the header, 48px from 640px and 64px from 1024px. Prose, headings and media containers share both edges and a 1056px maximum. The full-width decision replaces the 68ch prose limit. Set paragraphs flush left at 18px with 1.625 leading.

`MEDIA-019` through `MEDIA-023`: Keep project media square at the corners. Preserve native proportions and centre smaller pictures inside the shared column. Keep the inline film and controls visible together. See [media exceptions and spacing](docs/projects.md). `PROJECT-024` and `PROJECT-025` use a plain closing link and immediate native page navigation.

`PLAYER-001` through `PLAYER-023`: The [film player](docs/film-player.md)
uses 24px glyphs and centred 14/21 Inter time figures on a white strip
below the picture. At player widths up to 440px the 48px row splits into
two 44px rows, placing the timeline below the buttons. The 9px square
playhead sits on a 1px line. Show the preview time above the outlined
hover position. Selecting it shrinks the previous playhead over 150ms.
Use the same duration for the playback glyph and settings rotation.
Reduced motion changes state immediately. Fullscreen uses white controls
over black, with space for active captions. Keep transcripts in a native
disclosure below the documentary caption.

`INDEX-001` through `INDEX-005`: All three indexes use the same ordered groups with 16px medium Inter headings and 24px Source Serif 4 links, 22px on phones. Use up to three columns. The sheet index scrolls between the close control and Contact on short screens. Underline the current project with a solid stroke.

`RENDER-001` through `RENDER-004`: Preserve the composition during navigation and resizing. Pause offscreen, in a hidden tab and while the mobile menu is open. Adapt resolution to sustained slow frames. Reduced motion renders a static frame. On context loss or without WebGL, show the matching poster and name fill with a centred cover crop. Keep the CSS reflection when motion is allowed. Use system colours in forced-colour mode.

## Public interactions

`MOTION-001` through `MOTION-007`: Use 60ms for header underline appearance, 150ms for exits and player controls, 220ms for desktop opening and 320ms for link entry and the sheet. Reverse from the visible frame. Switch immediately for reduced motion.

`LINK-001` through `LINK-007`: Dotted inline and featured links join into a solid line on hover or visible focus. Grow each dot equally on both sides, across all wrapped lines together. Plain underlines draw from the left and retract to the right. Keep the text colour. Unavailable work appears as plain text.

`FOCUS-001` through `FOCUS-005` and `INTERACT-001` through `INTERACT-009`: Use a separate, immediate 2px foreground outline. Offset it by 4px for editorial and standalone links, 3px in directories and 6px in the header. Give standalone actions at least 44px in each dimension. Preserve natural inline boxes. See [public interactions](docs/interactions.md) for focus, input and history.

## Public accessibility and recovery

Round 10 confirms these [requirements and exceptions](docs/accessibility.md).
The [register](docs/design-coverage.md#round-10-accessibility-and-recovery)
tracks implementation and outstanding review.

- `ACCESS-003`: Outside `ART-007`, use at least 4.5:1 contrast for normal text, 3:1 for large text and 3:1 for meaningful controls and graphics. Keep the pale rules decorative.
- `ACCESS-004` refines `FOCUS-002`. On tightly set inline links, bring the 2px outline closer to the letters wherever the default 4px offset crosses nearby text. Preserve line height, wrapping and the underline. Keep the default offsets elsewhere.
- `ACCESS-005`, `ACCESS-006`: Reveal “Skip to content” on keyboard focus before the header. Show the whole focused control and outline clear of the sticky header and menu edges.
- `ACCESS-014` through `ACCESS-018`: Follow the résumé recovery layout. Use black on white, an editorial heading, a short explanation and plain links. Keep captions with their media. Avoid broken-image icons, decorative placeholders and visible diagnostic codes.
- `ACCESS-021`, `ACCESS-022`: Respect system colours and link cues in forced colours. Suppress interfering decoration. Allow vertical growth at 200% text size and at 400% zoom from a 1280px viewport.

## Administration

Round 11 confirms the [CMS requirements](docs/cms-requirements.md).
See the [current evidence](docs/design-coverage.md#round-11-cms-and-editorial-experience)
before changing the editor.

`CMS-001` through `CMS-008`: Keep Homepage, Projects and Media in the shared
header. Keep View site, Appearance and Sign out under Account. Order the
continuous homepage form as Biography, Selected work, Contact, Résumé and
Project categories. Retain the separate project list and BlockNote editor.
Give Save draft, Preview and Publish distinct actions.

`/admin` is an Operate surface using shared CMS release 1.4.0: self-hosted Red Hat Text for controls/copy, Red Hat Display for headings, square monochrome controls and system/light/dark appearance. `AdminLayout.astro` hosts the shared navigation and keyboard skip link. The host adapter is scoped to `.cms`; public Inter/Source Serif styling and case-study design remain unchanged. Sign-in is a narrow, vertically centred form; shared body gutters frame the editor's compact action header. See [workspace ownership and boundaries](docs/shared-workspace.md).

The editor stacks paragraph and selected-link details on phones, becoming a wider paragraph column and a narrower details column at `lg`. Admin page headings use 1.75rem Red Hat Display, section headings `text-lg font-medium`, labels 14/20 at 600, shared uppercase actions 12/16 at 600 and form values 16/24. Native `.cms-field` labels keep the shared 6px gap. Actions and fields inherit shared density targets (44px by default, 48px for coarse pointers), square 1px borders, and visible theme-ink focus outlines. Inline preview phrases keep their natural text line boxes rather than becoming large controls. Permanent-delete confirmation uses the semantic danger tone; its preceding review step remains explicit.

`CMS-009` through `CMS-022`: Show the selected phrase and its destination.
Omit obsolete preview fields and the Contact stills gallery. Show the actual
lead and supporting order in Selected work. Keep Contact link feedback beside
the copy. Distinguish the current and selected PDFs. Keep a compact review
of changed sections before homepage publication.

`CMS-023` through `CMS-028`: Keep title and category prominent. Summarise
completed optional details when collapsed. Show Draft, Published or Published
with changes in the project list. Both homepage and project previews use
public styles at desktop and mobile widths inside the private workspace.
Keep the homepage composition stable during editing.

`CMS-029` through `CMS-036`: Use an ink-filled primary Publish action,
neutral secondary hover surfaces and theme colours for focus and selection.
Explain disabled actions and keep feedback beside the task. Distinguish
transfer, processing, preview readiness and publication readiness in text.
Use immediate feedback without decorative motion. Stack details and wrap
actions at narrow widths. Provide non-drag alternatives and accessible
dialogs. Keep history comparisons as inert text and restores private.
