# Public interactions

Round 9 covers the homepage, project pages and résumé recovery. The [player](film-player.md)
retains its own scoped controls. The CMS has separate interaction requirements.
See the [test map](design-coverage.md#round-9-public-interactions).

## Motion

| ID | Requirement |
|---|---|
| MOTION-001 | Use motion to explain a change, track input or animate the commissioned artwork. Omit generic entrances, staggered reveals and decorative transitions. |
| MOTION-002 | Navigate between pages immediately with native links. Omit page curtains and exit delays. |
| MOTION-003 | Use the four durations below. Keep the header spring at 490/39, its gap tolerance at 100ms and the Contact ink lifetime at 520ms. |
| MOTION-004 | Reverse interrupted feedback from the displayed frame. Keep the moving menu edge and its rule together. |
| MOTION-005 | Respond to live reduced-motion changes immediately. Preserve the reading position, focus and deliberate playback. Re-enabling motion must not replay a completed opening. |
| MOTION-006 | Suspend hidden artwork and automatic playback. Resume only eligible activity, without a time jump. |
| MOTION-007 | Render available copy and controls immediately. Reserve space for media where dimensions are available. Omit shimmer and crossfades. |

The owner requested fewer durations. These values are the implementation choice:

| CSS token | Duration | Use |
|---|---:|---|
| `--motion-flash` | 60ms | Header underline appearance |
| `--motion-fast` | 150ms | Header underline fade, desktop close and editorial link exits. The shared player independently uses 150ms. |
| `--motion-normal` | 220ms | Desktop menu opening |
| `--motion-slow` | 320ms | Mobile sheet in either direction and editorial link entry |

## Links and focus

| ID | Requirement |
|---|---|
| LINK-001 | Use dotted underlines at rest in the biography, Contact, project prose and featured titles. Keep spaces between adjacent biography links outside the underlines. Join the dots on hover or visible focus. |
| LINK-002 | Start directory links, All projects, footer and standalone actions plain. Keep the downward arrow on the homepage only. |
| LINK-003 | Reserve the travelling underline for the header. Keep the current project solid and marked with `aria-current="page"`. |
| LINK-004 | Grow dots symmetrically and animate wrapped lines together. Preserve text layout and return to native dots on exit. |
| LINK-005 | Draw plain underlines left to right and retract towards the right. Use the text colour throughout. |
| LINK-006 | Keep visited links visually consistent and use standard cursors. |
| LINK-007 | Open external destinations in the same tab by default. Preserve modifier clicks, context menus and native email handling. |
| FOCUS-001 | Show an immediate 2px solid foreground outline independently of underline animation. |
| FOCUS-002 | Use 4px offset on editorial and standalone links, 3px in directories and 6px in the header. Keep the credit outline around the text inside its 44px target. [ACCESS-004](accessibility.md) permits a closer outline on tightly set inline links to prevent overlap. |
| FOCUS-003 | Outline only the featured title. Keep the whole story clickable. |
| FOCUS-004 | The most recent pointer or keyboard input controls the header line. An open Projects menu takes priority. |
| FOCUS-005 | Preserve native Tab order, Enter on links and Enter or Space on disclosures. Keep player shortcuts inside the player. |

## Input and history

| ID | Requirement |
|---|---|
| INTERACT-001 | Click, Enter or Space pins a temporary desktop menu. Activate again to close it. |
| INTERACT-002 | On the mobile sheet, keep initial focus on the toggle and retain native Tab navigation with the background inert. |
| INTERACT-003 | Escape dismisses only the innermost active interaction. Return focus to its control. |
| INTERACT-004 | On Back, restore the originating directory, biography or featured link, scroll position and artwork where available. Preserve browser history. |
| INTERACT-005 | Use native smooth same-page navigation, including `#top`. Jump immediately for reduced motion. |
| INTERACT-006 | Focus the destination so the next Tab reaches a relevant action. Keep headings and links clear of the sticky header. |
| INTERACT-007 | Give immediate underline feedback during touch. Clear it on release, cancellation or scrolling. Never delay navigation. |
| INTERACT-008 | Hybrid desktops start with stills. Deliberate mouse, trackpad or keyboard input enables eligible previews. Touch returns to stills and follows the link in one tap. |
| INTERACT-009 | Give standalone controls at least 44 × 44 CSS pixels. Keep links within sentences at their natural size. |
