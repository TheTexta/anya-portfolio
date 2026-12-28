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

[Selected work](docs/projects.md#selected-work) pairs 16px medium Inter labels
with upright Source Serif 4 titles and excerpts. The [project composition](docs/projects.md#project-composition)
uses the narrower 1056px column for prose and media alike.

All projects and Contact use native smooth scrolling to their targets below the sticky header. Reduced motion jumps immediately.

[Contact](docs/contact.md) mirrors the biography in black on white. Reserve
room for the [desktop credit](docs/contact.md#credit) below the paragraph.
The sticky header name is the homepage H1 and links home on project pages.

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

Use the [motion timings](docs/interactions.md#motion) and
[link and focus rules](docs/interactions.md#links-and-focus) across public
pages. Preserve natural inline boxes when drawing focus outlines.

## Public accessibility and recovery

Apply the [public requirements and exceptions](docs/accessibility.md).
Use the résumé page's black type, white paper and plain links for
[recovery pages](docs/accessibility.md#outages-and-media).

## Administration

Use the [CMS conventions](docs/cms-requirements.md#shared-workspace) within
the [shared workspace](docs/shared-workspace.md). Keep the public design in
content previews. Centre the narrow sign-in form vertically. Use shared gutters
around the compact action header.

Stack the biography above link details on phones. At `lg`, put details in
the narrower right column. Keep a 6px gap below labels. Use 14/20 labels
and 12/16 uppercase actions at weight 600, with 16/24 values. Keep 1px square
borders, theme-ink focus outlines and natural line boxes for inline phrases.
Use solid ink for Publish, neutral hover colours for secondary actions and
the danger colour for permanent deletion after review.
