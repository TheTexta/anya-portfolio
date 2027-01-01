# Public portfolio requirements

## Identity and authority

| ID | Requirement |
|---|---|
| CORE-001 | Introduce Anya, establish competence, show creative work, then offer contact. |
| CORE-002 | Keep the voice editorial, personal, expressive, cinematic, playful and restrained. |
| CORE-003 | Support only E. Legacy URLs resolve to E. |
| CORE-004 | Preserve D's pearlescent art, random compositions and reflection. |
| CORE-005 | Retire stacked stories and rotating labels. |
| CORE-006 | Apply confirmed decisions before written rules and exceptions, approved references, then observed behaviour. |
| CORE-007 | Interpret within the approved direction. Challenge inconsistencies. Keep public, CMS and shared component rules separate. |
| CORE-008 | Avoid generic cards, pills, incidental gradients, heavy trim or shadows, decorative icons, gratuitous entrances, excess instructions, forced symmetry and scroll interference. Preserve Anya's identity across shared code. |

## Type and colour

| ID | Requirement |
|---|---|
| TYPE-001 | Upright Source Serif 4 at 400 with automatic optical sizing for editorial copy. Inter 400 and 500 for functional copy. |
| TYPE-002 | Supplied Gilda Display wordmark only. Instrument Serif Italic only for the favicon. |
| TYPE-003 | Desktop and phone references in px: display 64 and 36, heading 44 and 32, subheading 24 and 22, body 18, interface 16, small 14. Allow interpolation and enlargement. |
| TYPE-004 | Tracking in em: display and headings −0.04, subheadings, name and directory −0.02, paragraphs and interface 0. |
| TYPE-005 | Left-align biography and Contact below 640px. Justify where readable from 640px. Allow long words in justified biography prose to hyphenate to limit wide gaps. Keep link labels free of automatic hyphenation. Project prose is flush left at 1.625 leading. |
| COLOR-001 | Public text and paper use pure black and white. |
| COLOR-002 | Use 1px rules, `#B9B6BF` for the directory and `#E3E1E5` for panels. |
| COLOR-003 | Reserve expressive colour for artwork, responsive navigation, Contact effect, favicon and project media. |
| COLOR-004 | Keep the public palette independent of system dark mode. CMS themes remain separate. |
| STYLE-001 | Round framed art and featured previews by 8px. Other public corners stay square. |
| STYLE-002 | Use named tokens. Check loaded faces, computed styles, contrast, visual changes and exceptions. |

## Layout and responsive behaviour

| ID | Requirement |
|---|---|
| GRID-001 | Prefer native Tailwind utilities. Start mobile, use `sm:` at 640px and `lg:` at 1024px. |
| GRID-002 | Use 4, 8 and 12 columns. Set desktop editorial content on the central ten. |
| GRID-003 | Keep a 16px frame and editorial margins of 16px on phones and 32px on tablets. Inset phone biography and Contact further. |
| GRID-004 | Cap homepage editorial content at 1200px, wordmark at 1144px and project media and prose at 1056px. |
| GRID-005 | Use 4, 8, 16, 24, 32, 48, 64, 96 and 128px spacing steps. |
| GRID-006 | Apply the approved lead split, supporting gutter and section gaps. |
| RESP-001 | Reduce nav margins to 8px before moving to two rows. Keep 8px separation and approved type. |
| RESP-002 | Reflow with content. Align structural edges exactly. Document optical offsets, usually 1 to 4px. |
| RESP-003 | Test 320, 390, 768, 1024, 1440, 1920px and wider, breakpoint neighbours and short landscapes. |
| RESP-004 | Test 200% enlargement, long and missing content, and fallback fonts. |
| RESP-005 | Exercise orientation changes, open menus, safe areas and moving browser chrome. |

## Artwork and introduction

| ID | Requirement |
|---|---|
| ART-001 | Keep marbled ink, textured paper and CD reflections. |
| ART-002 | Keep `#F20E3B`, `#FF5C8F`, `#B012C2`, `#7A1AB3`, `#FFFAFF`. |
| ART-003 | Constrain randomness per fresh visit. Preserve composition during interaction and history where possible. |
| ART-004 | Keep pronounced spatial curls, subtle continuous drift, varying intensity and stationary grain. |
| ART-005 | Ease pointer displacement over exposed artwork only. |
| ART-006 | Disable direct displacement on touch. |
| ART-008 | Invert the same composition inside the supplied wordmark. |
| INTRO-001 | Open full bleed with immediately usable biography and navigation. |
| INTRO-002 | Preserve native, reversible scroll. |
| INTRO-003 | Begin at 112% magnification and recede over 55% of viewport height. |
| INTRO-004 | Run the full wordmark sequence from 640px. |
| INTRO-005 | Sweep across 52% of viewport height, centred as the biography clears the header. |
| INTRO-006 | Hold for another 4% before exit. Keep the ink moving. |
| INTRO-007 | Phones omit the wordmark and hold. |
| INTRO-008 | Start framed and static with reduced motion or no JavaScript. Centre the biography vertically within the artwork from 640px. On phones, keep the 32px top inset. |
| RENDER-001 | Use the poster without WebGL and allow CSS reflection when motion is enabled. |
| RENDER-002 | Switch immediately on context loss and supply forced-colour alternatives. |
| RENDER-003 | Suspend invisible rendering and adapt to performance limits. |
| RENDER-004 | Maintain seven deterministic artwork references. |

## Navigation and index

| ID | Requirement |
|---|---|
| NAV-001 | Projects left, Anya Kasuri mathematically centred, Contact right. |
| NAV-002 | Sticky on both routes. Use 48px on tablet and desktop, 56px on phones. |
| NAV-003 | Reflow accessibly under enlargement. |
| NAV-004 | Change navigation colour at the paper boundary. |
| NAV-005 | Use one travelling 1.25px underline with descender clearance. |
| NAV-006 | Spring stiffness 490, damping 39. Appear in 60ms, disappear in 150ms and tolerate 100ms gaps. |
| NAV-007 | Rotate the 1.6px chevron by 180 degrees. |
| NAV-008 | Desktop full-width dropdown opens on hover and pins on click. |
| NAV-009 | Allow keyboard disclosure and safe diagonal pointer travel. |
| NAV-010 | Open in 220ms and close in 150ms with `cubic-bezier(.25,.55,.4,1)`. Track the moving edge with the lower rule. |
| NAV-011 | Underlying scroll closes temporary menus and preserves pinned menus. |
| NAV-012 | Below 1024px use a full-screen sheet with the supplied close icon and bottom Contact. |
| NAV-013 | Make the background inert while the sheet is open. Restore it on close and breakpoint changes. |
| NAV-014 | Use a reversible 320ms wipe with `cubic-bezier(.45,0,.55,1)`. |
| NAV-015 | Respect native browser Back, focus return and Escape. |
| NAV-016 | Switch immediately with reduced motion. Preserve native links and disclosure without scripts. |
| INDEX-001 | Use CMS category order, newest published first. Omit empty groups. |
| INDEX-002 | Use up to three columns, 16px Inter labels and 22px phone or 24px desktop serif links. |
| INDEX-003 | Mark the current project with a solid underline and `aria-current`. |
| INDEX-004 | Keep the permanent homepage index independent of selection. Restore the selected entry and focus. |
| INDEX-005 | Distinguish empty and unavailable states. |
