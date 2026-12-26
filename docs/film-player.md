# Film playback controls

The public `/work/[slug]` films and private editor Preview use the same below-film
black/white control row. The publication, upload and authentication paths are
unchanged. Native `controls` remain in the initial public HTML for progressive
fallback; enhancement replaces them only after the player stylesheet is present.
The adapter loads `hls.js` lazily and uses Media Source Extensions when available.
On native-only HLS browsers, Auto plays the master playlist and a manual
selection plays the variant URL supplied by that master, including its private signature.

Films start muted inline. Click or tap the picture to pause or resume, or use
the Play/Pause and Unmute buttons. If the browser blocks autoplay, the viewer
can still start playback manually.

For the three published films with black opening frames, `film-presentation.server.ts`
selects an inline still and a playback start by upload ID. Both the case study
and project page skip the black opening, including on preview loops. Aqualung
also uses a centred 1920 × 816 crop inline. Love, Birds keeps its original poster
and start time, with an offset 1920 × 1008 inline crop until the credits at
3:34 (frame 5 at 24 fps). Fullscreen fits the entire source.
These presentation edits leave the original streams, published metadata and
player timebase intact. Replacement uploads use the new film’s own defaults.

Work entries have a project menu on the left, Anya's home link centered and the
post title on the right. The menu lists published entries by category and
marks the current project. Browser Back restores the selected project link.

## Shared source

`src/lib/shared-video/player.ts` and `player.css` retain Anya's larger icons,
button sizes and narrow layouts. Review changes to both files against
`dextery-infrastructure/video/client/` before updating the paired hashes in
`fleet/engineering/pins.mjs` there. Keep `upload.ts` identical to the shared
uploader. `src/lib/video-playback.ts` connects the controls to HLS and imports
the CSS. The canonical `PLAYER.md` documents the API and cleanup contract.

`createFilmPlayer(video, { controls })` accepts `"overlay"` (default), `"below"`,
or `"none"`. Both visible layouts use an on-screen overlay in fullscreen. On
browsers without element fullscreen, the player fills the browser viewport
using the same picture and controls. Exiting restores the inline layout.
`none` supplies no native chrome, custom controls, or video tab stop; external
code can use `player.video.play()`, `.pause()`, `.muted` and `.currentTime`.
Mount the video in the document before enhancing it.

Private Refresh private playback keeps the original video, paused/playing intent,
time, mute and volume. Streaming instances, old metadata handlers and late play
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
settings, mute, seek, elapsed/duration, fullscreen**. On narrow films only the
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
action labels provide keyboard and screen-reader access without global shortcuts.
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
