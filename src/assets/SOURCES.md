# Preview image sources

Retrieved from the organisations' public websites and linked YouTube videos on 2026-11-09. Project destinations are listed in Anya’s public Linktree. These images identify the linked organisations, publications, and projects; ownership remains with their respective creators. Astro creates local WebP delivery images during the build.

| File | Context | Original image |
| --- | --- | --- |
| `tvm.png` | [TVM](https://www.tvmtelevision.com/) | https://images.squarespace-cdn.com/content/v1/63e86025e579fc1e268f9b95/4eda0d30-97f3-42ee-9aa4-164d81662a9c/tvmred.png?format=750w |
| `post-credits.jpg` | [Post-Credits](https://www.tvmtelevision.com/post-credits) | https://images.squarespace-cdn.com/content/v1/63e86025e579fc1e268f9b95/324a654f-e573-455d-b06f-77e704fba3d1/postcredvol2_page-0001.jpg?format=750w |
| `diwali.jpg` | [Diwali McGill event promotion](https://www.youtube.com/watch?v=z-M4sETn3Hk) | https://i.ytimg.com/vi/z-M4sETn3Hk/hqdefault.jpg |
| `nightmare-on-mctavish.jpg` | [TVM](https://www.tvmtelevision.com/), Nightmare on McTavish trailer | https://images.squarespace-cdn.com/content/v1/63e86025e579fc1e268f9b95/436ca6f4-c3ab-49a8-b7e2-3ba1787179a6/nightmare.jpg?format=750w |
| `student-bar-review.jpg` | [McGill student bar review](https://www.youtube.com/watch?v=N2kkvyDM6X0) | https://i.ytimg.com/vi/N2kkvyDM6X0/hqdefault.jpg |

## Homepage background

The violet follows the curved stripes to the edges. Its strength eases down over the outer 10% at the top and bottom, retaining 45% of each stripe’s local violet at the edge.

Both 682 × 1200 stills are renders of `src/components/folded-stripes.frag`, which adapts the fold geometry of the supplied `folded-stripes.html` study. Render at time zero with `uFoldSeed=vec4(0)`, the pointer off, `uVisibleArea=(1,1)` and `uBufferSize=(682,1200)`. `folded-stripes.webp` uses zero glyph coverage; `folded-stripes-name.webp` uses full glyph coverage and is clipped to the desktop wordmark by CSS. Both receive the same crop in the no-WebGL fallback. The supplied PNG informed the colours, fold density and ink fading; its pixels are not used in either render.

The retired B (infrared) fallback pair and shader path have been removed. The original folded-stripe pair remains for the fixed A backup.

`marbled-ink.webp` and `marbled-ink-name.webp` use the same render settings with `MARBLED_INK` defined. Their ribbons and grain are procedural; no reference-image pixels are used.

`marbled-disc.webp` and `marbled-disc-name.webp` use the same settings with both `MARBLED_INK` and `DISC_FINISH` defined. Both use the paper's pigment weights, including the red lip, and the same paper-derived concentric tracks and split-colour reflection. The name remaps the pigment palette, including pearl → deep indigo, not the reflection's angle or brightness. Only `marbled-disc-name.webp` was regenerated for that highlight-stop correction. Both are encoded as WebP at quality 90; the paper render is unchanged.

D's marbled-disc pair is the default fallback; C remains explicitly selectable. The fallback inks share a centred cover crop. Homepage prose and previews use self-hosted Source Serif 4 from `@fontsource-variable/source-serif-4`, including its optical-size axis.

The three replacement film posters are frames from Anya’s published 1280 × 720 HLS renditions, decoded with FFmpeg and encoded with Sharp as WebP at quality 82. `aqualung.webp` is from 7.2s, `ssmu-open-air-cinema.webp` from 5.5s and `the-huji-motion.webp` from 1.3s. The upload IDs and display settings live in `src/lib/publishing/film-presentation.server.ts`. Aqualung retains the source framing here so the same crop applies to its still and stream.

`contact-stills/` contains 32 frames selected from 70 samples of Anya’s seven published films on 2026-12-12. Each `<project-slug>--<centiseconds>.webp` names the `/work/<project-slug>` source and approximate timestamp. FFmpeg decoded the 640 × 360 public HLS rendition at 5% of duration plus 9.3% per sample. Aqualung and Love, Birds had their letterboxing removed. Sharp centre-cropped to 512 × 288 and encoded WebP at quality 78. Withdrawing a project removes its frames from the CMS gallery but does not revoke the bundled public files.

The [portfolio Figma file](https://www.figma.com/design/P5gauYoTKwX8KMVYytOVHu/Anyas-site?node-id=0-1) supplies `case-study.jpg` (the shared 640 × 360 film still), `portfolio-wordmark.svg` (Gilda Display outlines, used as the CSS and WebGL mask), `menu-bars.svg` and `menu-close.svg`. These are the original design assets, not screen captures.

`public/favicon.ico` uses a single D composition at 682 × 1200, time zero, with `uFoldSeed=(0.74,-0.62,0.21,-0.48)` and no pointer. The paper and name ink share a 340 × 340 crop at (84, 790) from the top left. “AK” is centred in Instrument Serif Italic 400 and masks the name ink just like the homepage title. The icon contains 16, 32, 48 and 64 px versions of that composition.
