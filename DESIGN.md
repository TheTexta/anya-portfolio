---
name: Anya Kasuri
description: A marbled Gilda Display wordmark behind white Source Serif 4 prose, framed by Inter navigation.
colors:
  ink: "#04000f"
  mobile-ink: "#04010a"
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
    fontSize: "1.5625rem"
    fontWeight: 400
  name-sm:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontSize: "1.3125rem"
    fontWeight: 400
  name-xs:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontSize: "1.1875rem"
    fontWeight: 400
  work-label:
    fontFamily: '"Inter Variable", sans-serif'
    fontSize: "0.9375rem"
    fontWeight: 500
  feature:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontSize: "clamp(2.4375rem, 4.445vw, 4rem)"
    fontWeight: 400
    lineHeight: 1.04
  feature-md:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontSize: "clamp(2.5rem, 6vw, 3.375rem)"
    fontWeight: 400
    lineHeight: 1.04
  feature-sm:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontSize: "clamp(2.125rem, 10.25vw, 2.75rem)"
    fontWeight: 400
    lineHeight: 1.05
  supporting:
    fontFamily: '"Source Serif 4 Variable", serif'
    fontSize: "clamp(2rem, 3.15vw, 2.875rem)"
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
    fontFamily: '"Inter Variable", sans-serif'
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.7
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
  "3": "0.75rem"
  "4": "1rem"
  "6": "1.5rem"
  "16": "4rem"
---

# Design System: Anya Kasuri

## Overview

The homepage pairs a white biography with Anya's name set into the marbled artwork. Underlined phrases link directly to her published work.

## Colors

The homepage defaults to E, with the same pearlescent introduction as `/?variant=d`. Unknown variant values, including the retired `/?variant=b`, resolve to E. B's shader and fallback assets have been removed. `/?variant=a` remains a fixed backup of the original folded-stripe print; its composition and poster crop do not vary on reload.

`/?variant=c` generates a fresh marbling on each load. The two main ink pulls vary in position, width, curl direction and strength. Some sheets develop a third curl where the streams meet; others leave a broad pool. Scarlet, violet and rose retain feathered edges and fine stationary grain. The name uses a palette negative of the same pools.

`/?variant=d` keeps C’s paper ink and grain. Only the palest parts of a curl catch a brief pearly glint when they line up with the light. A faint colour fringe and fine concentric tracks are confined to that highlight. The name remaps the same pigment weights, including the scarlet lip, to its palette negative. Both share the paper’s reflection field: no separate glyph angle or brightness test shifts the glint at a letter edge. The pearly highlight stop maps to the existing deep indigo inside letters, retaining contrast at the brightest glint. Reduced motion holds the reflection still.

Type is shadow-free at rest. Only the closing paragraph briefly splits into pink and violet impressions during pointer movement.

The biography, links and focus outlines are white. The shader computes pink, scarlet and violet stripes on a warped sheet, using the print as a visual reference. The inks drift independently and fade into a red midtone where the fold compresses. Inside the name the same ink proportions map to a palette negative (pink → violet, scarlet → pink, violet → scarlet), preserving fine transitions. A translucent violet stripe crosses the letters. Only the exposed artwork reacts to the pointer. Reduced motion and browsers without WebGL show stills rendered from the same shader.

## Typography

Source Serif 4 at weight 400 uses its optical-size axis for the justified biography and closing paragraph (64/64 desktop, 36/36 mobile), the centred home link (25px, 21px on phones) and stacked case descriptions (20/20). The desktop artwork uses the supplied Gilda Display SVG for both the live ink mask and the fallback. Inter Bold sets the centred footer credit at 12px and stacked case titles at 40px. Projects and Contact use medium Inter at 16px, 15px on phones.

## Layout

The homepage opens with the print filling the viewport behind the sticky navigation and centred biography. The biography scrolls immediately. On desktop, the print stays in place and pulls back into 16px side and bottom gutters. Its top edge stays flush with the 48px header once the paper has covered the navigation. As the biography scrolls out, a broad, soft CD reflection sweeps left to right inside the Anya Kasuri wordmark, using D’s split colours and concentric tracks. The sweep spans 52% of a viewport and reaches the centre as the last line clears. The original inverted marbling returns directly behind it. After another 4% the panel scrolls away. The marbling continues to curl and drift throughout the hold and exit. Scrolling up reverses the sequence. Phones scroll the print away with the biography, without the wordmark stage.

The shared header has no bottom stroke or tint. Over the homepage print, native lettering and the travelling underline sample the palette-negative image under translucent white ink. The lettering, underline and chevron turn dark at the edge of the white paper as the print recedes. The Projects dropdown’s bottom rule follows the moving edge from the first visible frame, including on reversal. The wipe continues through the header on close, stopping at the current scroll edge.

Reduced motion and no JavaScript use the framed composition from the start. At 1440px, the 1408 × 868px print sits 16px below the 48px header. The desktop footer is 16px tall. The biography spans the inner ten of twelve columns, centred over the 1144px wordmark. Below 42rem the header is 56px tall. At 390px the framed print measures 358 × 630px; the biography starts 32px below its top edge with no wordmark. Longer biographies expand the print.

Projects, Anya Kasuri and Contact share a baseline. The underline is hidden at rest. On hover or keyboard focus it springs from the centre to the active word, stays under Projects while open and fades in place on departure. It sits 2px below the baseline (y=34px desktop, 37px phone), clearing the “y” and “j” by about 2px. Target thicknesses of 1.25px and 1.125px snap to physical pixels. Desktop Projects opens a full-width white dropdown on hover, click or keyboard activation. Below 64rem it opens a full-screen sheet with the supplied close icon and Contact at bottom left. Closing reverses the wipe; reduced motion switches immediately. Returning restores the selected title.

The Projects chevron has a 1.6px stroke at standard text size. It rotates a half-turn with the disclosure, reversing on dismissal. Reduced motion switches its direction instantly.

In the stacked variants, as a study crosses the centre of the viewport below the desktop header, the Projects label turns upward into that study’s CMS category. The 360ms turn repeats between studies and restores Projects outside the section. The button still opens the project index. Only the lettering turns; the header stays in place and the underline tracks the new width with a Motion spring (stiffness 490, damping 39). Reduced motion switches the label immediately. Without JavaScript it reads Projects.

The default edition (`/` or `/?variant=e`) aligns Selected work and the All projects shortcut with the biography. Medium Inter labels sit above a 40/60 caption and still separated by 40px. Source Serif 4 carries the dotted linked titles and short lead excerpt. The supporting stills share a height using their visible aspect ratios and a 24px gutter. Below 64rem the lead still precedes its caption; below 42rem the supporting articles stack. The permanent index below one light rule counts unique published projects independently of selections.

In A, C and D, Selected Works stacks padding-free rows in editorial order. The wrapper shares the artwork’s 16px side gutters at every width, with 32px gaps and 16px above and below on desktop. Phones use 48px gaps, 16px above and 32px below. The header category switches at the midpoint of each desktop gap.

On desktop, media alternates right, left, right by visible position. Titles align to the outer edge of the copy column and start level with the media. Copy spans four columns, media eight, with a 16px gutter. Each preview follows the picture’s aspect ratio. Aqualung’s letterboxed 16:9 encode displays its centred 2.35:1 picture. On phones the still comes first, with 32px between the still and title. Justified 20/20 Source Serif 4 fills the space below the title on desktop and runs up to twelve lines on phones. Long text ends with an ellipsis above a separate bottom-right Read more row in 16/20 medium Inter. The artwork and film previews share the 8px `Radius/Media` corner radius.

All projects and Contact use native smooth scrolling to their targets below the sticky header. Reduced motion jumps immediately. The closing white section centres a black paragraph matching the biography’s width, justified type and dotted inline links. Homepage → Contact pairs the paragraph with email and LinkedIn fields and previews the linked words below. The résumé link appears only for a published PDF. Keyboard focus outlines each link. The desktop-only footer centres the cap-trimmed credit on white without a rule.

Contact stays on a plain white background. Black type stays sharp while each letter’s pink and violet impressions separate by up to 6px per colour. The colours curl along the pointer’s path and settle within 520ms, with violet lingering a little longer. Touch, reduced motion and forced colours keep the static paragraph.

In the default edition on hover-capable desktops, the lead film plays muted as it enters view. Each film preloads its opening segment behind its still. Hovering a film story or focusing its link transfers playback immediately, leaving the previous film paused on its last frame. Crossing a gap keeps the selected film playing. Scrolling it out of view pauses it until it returns.

In the stacked layouts, on first entering the viewport after the first study, the desktop title types in within 170ms and the description’s words gather and settle in four overlapping groups. Hovering or focusing a film story starts its preview; leaving pauses it and cancels unfinished loads. Both layouts omit preview controls and use stills for reduced motion.

`SiteHeader.astro` supplies the same responsive header on the homepage and every `/work/` page. The homepage name is the H1. On project pages the name links home, the article title is a screen-reader-only H1 and the current project link has `aria-current="page"` in both menus. The reading surface is white with Inter text and media at natural proportions. Content begins 32px below the header (48px from 640px, 80px from 1024px). Escape closes the menu and restores trigger focus; Back restores the previously selected project. Native disclosure and real links remain usable without JavaScript.

The [film player](docs/film-player.md) uses 24px glyphs and centred 14/21 Inter time figures below the picture. The 48px control row splits into two 44px rows on narrow players, placing the timeline below the buttons.

All three indexes use the same ordered groups with 15px medium Inter headings and 22px Source Serif 4 links (25px in the archive). Below 42rem groups stack with 14px headings and 22px links. The sheet index scrolls between the close control and Contact on short screens.

C/D positions, widths and strengths vary once per document; navigation within the index and resizing keep the composition stable. A keeps its fixed composition. The artwork pauses off screen and while the mobile menu is open. Reduced motion renders a static seeded frame. Without WebGL, both the poster and the name fill use the same centred cover crop.

## Public links

Outside the three header actions, dotted underlines join into a solid line on hover or visible focus. Each dot grows equally to the left and right, then shrinks back on exit. Plain links draw from the left and retract to the right. Both use the text colour and follow the header's spring travel and fade (380ms in, 140ms out). Wrapped links keep their line breaks. Reduced motion switches immediately. Keyboard focus adds a separate outline. Unavailable work appears as plain text.

## Administration

The shared admin header has three destinations: Homepage, Blog posts and Media. Homepage contains the biography editor, résumé replacement and ordered category list. The post workspace uses a separate list and BlockNote writing surface, with distinct Save draft, Preview and Publish actions. Project admins can edit the publication order within their post using the block controls; no admin navigation or authoring library appears on public pages.

`/admin` is an Operate surface using shared CMS release 1.4.0: self-hosted Red Hat Text for controls/copy, Red Hat Display for headings, square monochrome controls and system/light/dark appearance. `AdminLayout.astro` hosts the shared navigation and keyboard skip link. The host adapter is scoped to `.cms`; public Inter/Source Serif styling and case-study design remain unchanged. Sign-in is a narrow, vertically centred form; shared body gutters frame the editor's compact action header. See [workspace ownership and boundaries](docs/shared-workspace.md).

The editor stacks paragraph and selected-link details on phones, becoming a wider paragraph column and a narrower details column at `lg`. Admin page headings use 1.75rem Red Hat Display, section headings `text-lg font-medium`, labels 14/20 at 600, shared uppercase actions 12/16 at 600 and form values 16/24. Native `.cms-field` labels keep the shared 6px gap. Actions and fields inherit shared density targets (44px by default, 48px for coarse pointers), square 1px borders, and visible theme-ink focus outlines. Inline preview phrases keep their natural text line boxes rather than becoming large controls. Permanent-delete confirmation uses the semantic danger tone; its preceding review step remains explicit.

The ink-filled Publish action is primary; secondary controls use a neutral hover surface. Focus, form outlines and selection use theme tokens rather than fixed black. Disabled controls use reduced opacity and disabled cursors. Status text names loading, unpublished edits, validation, upload, publishing, conflict, and success states without relying on colour. The link destination selector groups published projects by category. Saved preview details appear only in the editor. Post publication has a final review; private content preview has desktop/mobile widths; draft history compares inert text side by side and restores only through the existing private save path.
