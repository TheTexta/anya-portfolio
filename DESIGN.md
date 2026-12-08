---
name: Anya Kasuri
description: An Instrument Serif Italic name woven into marbled ink, with an upright white Instrument Serif introduction.
colors:
  black: "#000000"
  white: "#ffffff"
  plum: "#280a20"
typography:
  name:
    fontFamily: '"Instrument Serif", serif'
    fontStyle: italic
    fontWeight: 400
  introduction:
    fontFamily: '"Instrument Serif", serif'
    fontStyle: normal
    fontSize: "1.25rem"
    fontWeight: 400
    lineHeight: 1.625
  introduction-sm:
    fontFamily: '"Instrument Serif", serif'
    fontStyle: normal
    fontSize: "1.5rem"
    fontWeight: 400
    lineHeight: 1.625
  preview:
    fontFamily: '"Instrument Serif", serif'
    fontStyle: normal
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  preview-title:
    fontFamily: '"Instrument Serif", serif'
    fontStyle: normal
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  form-value:
    fontFamily: '"Inter Variable", sans-serif'
    fontSize: "1rem"
    fontWeight: 400
  post-body:
    fontFamily: '"Inter Variable", sans-serif'
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.7
rounded:
  square: "0px"
  menu-stroke: "1px"
spacing:
  "1": "0.25rem"
  "3": "0.75rem"
  "4": "1rem"
  "6": "1.5rem"
  "16": "4rem"
components:
  preview-card:
    backgroundColor: "{colors.plum}"
    textColor: "{colors.white}"
    typography: "{typography.preview}"
    rounded: "{rounded.square}"
    padding: "{spacing.4}"
    width: "18rem"
---

# Design System: Anya Kasuri

## Overview

The homepage places a white biography above Anya's name set into the folded-stripes artwork. Project and organisation links reveal compact, factual previews.

## Colors

The homepage defaults to the pearlescent marbling (D), also available at `/?variant=d`. Unknown variant values, including the retired `/?variant=b`, resolve to D. B's shader and fallback assets have been removed. `/?variant=a` remains a fixed backup of the original folded-stripe print; its composition and poster crop do not vary on reload.

`/?variant=c` generates a fresh marbling on each load. The two main ink pulls vary in position, width, curl direction and strength. Some sheets develop a third curl where the streams meet; others leave a broad pool. Scarlet, violet and rose retain feathered edges and fine stationary grain. The name uses a palette negative of the same pools.

`/?variant=d` keeps C’s paper ink and grain. Only the palest parts of a curl catch a brief pearly glint when they line up with the light. A faint colour fringe and fine concentric tracks are confined to that highlight. The name remaps the same pigment weights, including the scarlet lip, to its palette negative. Both share the paper’s reflection field: no separate glyph angle or brightness test shifts the glint at a letter edge. The pearly highlight stop maps to the existing deep indigo inside letters, retaining contrast at the brightest glint. Reduced motion holds the reflection still.

On D, text has no shadow, including the menu and résumé link.

The biography, links, preview borders and focus outlines are white. The shader computes pink, scarlet and violet stripes on a warped sheet, using the print as a visual reference. The inks drift independently and fade into a red midtone where the fold compresses. Inside the name the same ink proportions map to a palette negative (pink → violet, scarlet → pink, violet → scarlet), preserving fine transitions. A translucent violet stripe crosses the letters. The pointer shift tapers to zero at its radius. Reduced motion and browsers without WebGL show stills rendered from the same shader. Previews use opaque plum.

## Typography

The biography, inline links and all preview text use locally bundled upright Instrument Serif at weight 400 across all homepage variants. Only the artwork H1 is explicitly Instrument Serif Italic 400; the shader waits for that face and uses the H1's computed font and DOM baseline for matching glyph metrics. Both normal and italic Latin font files are self-hosted. The project index and résumé link keep Inter Variable. The introduction uses `text-xl leading-relaxed`; preview text and titles use `text-sm leading-normal` (14px/21px) at weight 400.

## Layout

The white biography and the non-selectable name share the viewport centre. The name stays fixed inside the artwork; the biography paints in front and can scroll when it is longer than the screen. The biography has 24px mobile gutters, a 70vw measure from 640px, and a 40vw measure from 1024px.

The desktop project index sits in the left gutter. Hover, tap or keyboard activation reveals indented titles without arrows or underlines; Motion opens each disclosure over 220 ms and closes it in 140 ms. Below 64rem, the upper-left hamburger opens a full-screen index over the current folded artwork. A 7px backdrop blur softens the folds, 1.2× brightness lifts the exposure, and a static grain tile blends in screen mode. The wipe travels down over 320 ms, revealing stationary white headings, titles and the bottom-right `Resume` link, as the white outer bars meet in an X and the middle bar shrinks to a centred dot. Every category is expanded. Closing reverses the wipe; reduced motion changes state immediately. On desktop `Resume` stays visible. Returning to the index restores the selected title.

Each `/work/` page uses a white reading surface, Inter text, and media at its natural proportions. Its header has the same hamburger at left at every width, the italic serif `Anya Kasuri` home link at the true viewport centre, and the sole H1 at right in Inter. Equal flexible side columns keep the name centred independently of the title; long titles wrap within the right column rather than colliding with the name. The body begins 32px below the header (48px from 640px). The reused full-screen sheet is white with plum text on entries, with the same wipe and X animation. Categories appear only in the grouped project sheet, and the current project link is underlined, medium-weight and marked `aria-current="page"`. Escape closes the sheet and restores trigger focus; Back restores the previously selected project in the sheet. Native disclosure and real project links remain usable without JavaScript.

C/D positions, widths and strengths vary once per document; navigation within the index and resizing keep the composition stable. A keeps its fixed composition. The artwork holds its current frame during the mobile menu wipe and resumes from the same phase when the wipe settles. Reduced motion renders a static seeded frame. Without WebGL, both the poster and the name fill use the same per-load crop (fixed for A).

## Elevation & Depth

Preview overlays use `z-10`, an opaque surface, and a border, with no shadow or animated transition.

## Shapes

Preview cards are square with a 1px white border. Images use `object-contain`, retaining their full composition rather than cropping.

## Components

`PreviewLink.astro` renders a normal external anchor, not a button or modal. Its persistent dotted underline uses `underline decoration-dotted decoration-1 underline-offset-4`. Keyboard focus adds a 1px outline in the current text colour with a 4px offset.

The initially invisible `role="tooltip"` wrapper becomes visible through `data-open`. Its card uses the frontmatter's preview-card tokens, with `max-w-[calc(100vw-3rem)]`. Bundled TVM and Post-Credits images are converted by Astro to WebP at width 512. CMS uploads use validated R2 WebP images; their displayed boxes retain `mb-3 h-40 w-full object-contain` (12px bottom gap, 160px height). Links without an image use text-only cards. Each card contains a regular-weight title and an optional descriptive sentence separated by `mt-1` (4px). The anchor's `aria-describedby` references the sentence only when present.

The wrapper is viewport-bottom-fixed by default (`fixed bottom-6 left-1/2 -translate-x-1/2 pb-3`): 24px bottom offset plus 12px transparent bottom padding. Only **width ≥1024px AND height ≥700px** switches it to `absolute bottom-full` above its relative link wrapper; horizontal centring is retained. Opening measures the card; if it would cross a 16px viewport gutter, `data-detached` keeps the fixed placement instead, so links near the top of the longer paragraph remain usable.

Non-touch pointer entry opens one preview unless keyboard-visible focus is active. Focus entering a link opens its preview and closes others; leaving its wrapper closes it. Pointer movement retains an unfocused preview inside the axis-aligned safe corridor spanning the link and tooltip rectangles, including their gap; leaving it closes the preview without a timer. A focused preview remains open during pointer movement. Escape closes all previews. Touch pointer events do not open or dismiss previews; normal link navigation is preserved.

## Administration

The shared admin header has two destinations: Homepage and Blog posts. Homepage contains the biography editor, résumé replacement and ordered category list. The post workspace uses a separate list and BlockNote writing surface, with distinct Save draft, Preview and Publish actions. Project admins can edit the publication order within their post using the block controls; no admin navigation or authoring library appears on public pages.

`/admin` is an Operate surface within the same visual system, not a dashboard or a separate brand. Its surface brief is `.impeccable/surfaces/src-pages-admin-index-astro.md`. `AdminLayout.astro` keeps self-hosted Inter, black/white selection, and a keyboard skip link. Sign-in is a narrow, vertically centred form; the editor uses a `max-w-6xl` container with a compact action header.

The editor stacks paragraph and selected-link details on phones, becoming a wider paragraph column and a narrower details column at `lg`. Page headings use `text-2xl font-medium`, section headings `text-lg font-medium`, labels/help/actions `text-sm`, and form values `text-base`. Primary buttons and fields use `min-h-11` (44px), square 1px borders, and visible black focus outlines. Inline preview phrases keep their natural text line boxes rather than becoming large controls.

The black-filled Publish action is the primary control; secondary controls invert black/white on hover. Disabled controls use reduced opacity and disabled cursors. Status text names loading, unpublished edits, validation, upload, publishing, conflict, and success states without relying on colour. Selected-link previews retain the public card's image-fit, title weight, and descriptive spacing. There are no added shadows, gradients, icons, or decorative motion. The new surface reuses existing colour/font/shape tokens; the public composition remains unchanged.
