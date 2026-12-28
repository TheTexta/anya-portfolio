# Film playback controls

The public `/work/[slug]` films and private editor Preview use the same below-film
black/white control row. Native `controls` remain in the initial public HTML for progressive
fallback; enhancement replaces them only after the player stylesheet is present.
The adapter loads `hls.js` lazily and uses Media Source Extensions when available.
On native-only HLS browsers, Auto plays the master playlist and a manual
selection plays the variant URL supplied by that master, including its private signature.

## Round 7 requirements

| ID | Public project film behaviour |
|---|---|
| PLAYER-001 | Autoplay only a film that opens the article, muted, inline and visible. With reduced motion or Save-Data wait for Play. All later films require deliberate playback. |
| PLAYER-002 | Pause offscreen or in a hidden document. Resume an automatically suspended opening only if the viewer has neither paused it nor chosen another film. |
| PLAYER-003 | Play one film at a time. Preserve the previous film's position. |
| PLAYER-004 | Start muted. Remember intentional audio changes within this project, resetting on a fresh visit. |
| PLAYER-005 | Keep the final frame and offer Replay. Homepage previews still loop. |
| PLAYER-006 | Keep a permanent white inline strip with black controls beneath the picture. |
| PLAYER-007 | Use a 48px row or two 44px rows, 24px icons, 44px minimum targets, a 1px timeline, 9px square playhead and 14px Inter time. |
| PLAYER-008 | Offer play, quality, mute, captions when available, timeline, time and fullscreen. |
| PLAYER-009 | Click or tap the picture to toggle. Show a centred play affordance when waiting for deliberate playback. |
| PLAYER-010 | Outline the hover position, fill on selection and shrink the previous square over 150ms. Drag a single playhead. Touch seeks directly. |
| PLAYER-011 | Place a small Inter timestamp above the hover position. |
| PLAYER-012 | Morph play/pause and turn settings over 150ms. Make changes immediate with reduced motion. |
| PLAYER-013 | Fit the complete original in fullscreen and overlay white controls on a black bottom strip. While captions are on, reserve space for the strip to keep bottom cues visible. |
| PLAYER-014 | Hide fullscreen controls after 2.5s idle while playing. Reveal on pointer, tap or key activity. Keep visible during pause, seeking, menu use and keyboard focus. |
| PLAYER-015 | Keep the video, time, audio, selection, document position and focus through fullscreen. If the poster button has disappeared, return focus to Play/Pause. |
| PLAYER-016 | Start with Auto. Offer only actual resolutions and preserve a manual choice through fullscreen and renewal where available. |
| PLAYER-017 | Retain the poster until presentation of the first frame. Delay loading feedback by 500ms. |
| PLAYER-018 | Keep the last frame and controls during buffering. Recover automatically and report persistent buffering. |
| PLAYER-019 | Show one concise failure with Retry below the affected film. Keep the article, poster and playhead. |
| PLAYER-020 | Scope Space/K, Left/Right (5s), M, F, Escape and Home/End to the player. Preserve native button and quality-menu keyboard behaviour. |
| PLAYER-021 | Accept one authored WebVTT caption or subtitle track per film placement. Only expose the CC action for an available track. If it fails to load, keep the film playing and return focus from CC to Play/Pause. |
| PLAYER-022 | When supplied, place the plain-text transcript in a native disclosure beneath the documentary caption. |
| PLAYER-023 | Keep generic controls in the canonical player. Anya owns playback policy, crops, editorial typography, publishing and spacing. |

See [editing and release order](work-publishing.md#project-details-and-release-order).
Public films opt into `cinematic` controls. The project adapter schedules
playback with `autoplay: false`, handles failures with `onRetry` and
requests `preserve` and `resumePlayback` on retry. After a terminal failure,
Play and Retry both reattach the source, including before the first frame.
Only published article
data supplies the public text track. The editor can preview an unpublished
track without uploading it to a separate service.

For the three published films with black opening frames, `film-presentation.server.ts`
selects an inline still and a playback start by upload ID. Both the case study
and project page skip the black opening on initial playback. Preview loops
repeat the skip. Project viewers can seek to zero. Aqualung
also uses a centred 1920 × 816 crop inline. Love, Birds keeps its original poster
and start time, with an offset 1920 × 1008 inline crop until the credits at
3:34 (frame 5 at 24 fps). Fullscreen fits the entire source.
These presentation edits leave the original streams, published metadata and
player timebase intact. Replacement uploads use the new film’s own defaults.

Work entries have a project menu on the left, Anya's home link centred and
Contact on the right. The menu lists published entries by category and
marks the current project. Browser Back restores the selected project link.

For Anya, [ACCESS-010 and ACCESS-011](accessibility.md) keep timed captions,
transcripts and visual descriptions optional at publication. Validate supplied
tracks and preserve the existing controls. Meaningful image descriptions
remain required under `MEDIA-023`.

## Shared source

Copy `player.ts`, `player-picture.ts`, `player-timeline.ts` and `player.css`
from `dextery-infrastructure/video/client/` to `src/lib/shared-video/`.
Verify all four files byte for byte. Anya's `src/lib/video-playback.ts`
adapts HLS and imports the stylesheet. The canonical `PLAYER.md` documents
the API and cleanup contract. `src/lib/project-playback.ts` opts into
`errorAnnouncement: "alert"` for projects. Other players keep the default
`status` announcement.

Only project players opt into cinematic shortcuts. The Media inspector
uses default controls. In both fullscreen modes, Space activates a focused
button. The viewport fallback stays inside an open dialog so its controls
remain interactive. Run `npm run test:player` to exercise both layouts.

Before release, check the source and installed hashes in the infrastructure
file `fleet/engineering/pins.mjs` and Anya's `verification/shared.json`.
Verify the narrow controls and rerun the fleet playback check alongside
`npm run check:requirements -- --shared`.

`createFilmPlayer(video, { controls })` accepts `"overlay"` (default), `"below"`,
or `"none"`. Both visible layouts use an on-screen overlay in fullscreen. On
browsers without element fullscreen, the player fills the browser viewport
using the same picture and controls. Exiting restores the inline layout.
`none` supplies no native chrome, custom controls, or video tab stop; external
code can use `player.video.play()`, `.pause()`, `.muted` and `.currentTime`.
Mount the video in the document before enhancing it.

**Refresh private playback** keeps the original video, paused/playing intent,
time, mute and volume. Once the film has shown a frame, refreshing a paused
preview keeps the frame visible without bringing back the opening poster.
If the preview's text track fails, CC disappears and focus returns to the
playback button inside the preview. Streaming instances, old metadata handlers and late play
promises cannot update a replacement source. Leaving Preview disposes its
players; late private refresh responses are ignored rather than resurrecting a
player or updating the draft. `playback-unavailable` is observed on the affected
video only, so another film's error does not expose the wrong message.

The editor also accepts an explicitly ready **limited private preview** while
full processing continues. Polling never replaces a mounted player's source.
That preview may be a single signed variant playlist without a poster; it cannot
make a processing film publishable.

## Local-only diagnostics

On an Astro development server opened through `localhost`, `127.0.0.1` or `[::1]`,
append `?videoDiagnostics=1` to the page URL and reload. For an editor upload,
put the flag on `/admin/posts/<id>`; for playback it also works on local work
pages. Browser Console entries prefixed **[Anya film diagnostics]** show:

- Upload-call duration, outcome, resumed part count, retries and completion result.
- Play-intent-to-first-presented-frame time, rebuffer duration and fixed playback
  error categories, as provided by the shared callbacks.

The adapter wires `transferVideo` and `enhanceVideoPlayer` without changing the
vendored sources. Diagnostics are off by default, unavailable in production
builds or non-loopback browsers, and never sent over the network or persisted.
There is no measurement buffer, beacon, analytics endpoint, ID, filename, signed
URL or raw exception in these summaries. Existing upload recovery storage is
unchanged and receives no measurements. Remove the flag and reload to stop.
Unsupported compositor-frame APIs do not invent first-frame timings, and failed
observations cannot break upload or playback. Synthetic local timings are not
production performance evidence.

## Visual direction

Experience on public film pages; Operate in the private preview. Inherit Anya's
white reading surface and Inter controls. The order is **play/pause, playback
settings, mute, optional captions, seek, elapsed/duration, fullscreen**. On narrow films only the
seek line wraps. The gear opens each film's quality choices. **Auto** (default)
lets the streaming engine adapt as bandwidth changes. Manual choices are taken
from the actual renditions in the film's master playlist; switching back to Auto
resumes adaptation. A private URL renewal keeps the viewer's selection when
that resolution is still available. A 360p-only master has no 720p option.

The [Figma player](https://www.figma.com/design/P5gauYoTKwX8KMVYytOVHu/Anyas-site?node-id=49-200)
uses a 48px row, 24px glyphs and a centred 96px time slot. The 1px seek line
has a 9px square thumb and 8px horizontal insets. Below is black-on-white;
overlay reverses to a solid black backplate so bright footage never removes
contrast. At player widths up to 440px, the controls use two 44px rows with
the seek line inset 16px on the second. Every action retains at least a 44px
target. Native buttons, visible focus, range semantics and synchronized
action labels provide keyboard and screen-reader access.

Hovering over the timeline shows a hollow 9px square at the seek position.
Clicking fills the square and shrinks the old playhead in place over 150 ms.
Dragging moves a single playhead. Touch has no hover preview. Reduced motion
skips the shrink.

Press Space on the timeline or film surface to pause or resume. Holding Space
toggles playback once. A focused button, including Exit fullscreen, keeps its
native Space action. In the quality menu, Space selects the focused option.
Inline, the menu uses the sticky header's position when choosing where to open.
Viewport fullscreen keeps enlarged time text and forced-colour controls.

Play and pause morph into each other over 150 ms as playback changes, including
picture taps. The settings gear turns when its menu opens and turns back on
dismissal. Both controls change state immediately with reduced motion.

## Focused local checks

```sh
npm run check
npx playwright install webkit
npx playwright test -c tests/player/playwright.config.ts
```

The isolated browser suite runs Astro at `127.0.0.1:4338` and a player-only
loopback fixture at `127.0.0.1:54338`; it does not use ports 4322 or 54329, live
credentials, database mutations, upload services, or production media. It needs
local `ffmpeg` to generate synthetic test-pattern MP4/HLS fixtures in the approved
temporary directory, Chrome (or `PLAYWRIGHT_CHANNEL=chromium`), and Playwright
WebKit for the native-HLS check on supported platforms.

Coverage: muted HLS autoplay, picture play/pause, mute/seek, multiple films and scoped errors,
fullscreen/focus retention, mobile target/layout geometry, no-JS native fallback,
default overlay, no-control presentation, a viewport fullscreen fallback,
private paused/playing refresh and disposal during an in-flight refresh. The
two-resolution fixture verifies manual switches using decoded dimensions,
Auto upgrades after a throttled connection recovers, and native HLS switching.
The fallback can be verified by disabling element fullscreen in the test browser;
this does not replace a physical iPhone Safari check.
