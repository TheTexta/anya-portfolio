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

Both 682 × 1200 stills are renders of `src/components/folded-stripes.frag`, which adapts the fold geometry of the supplied `folded-stripes.html` study. Render at time zero with `uFoldSeed=vec4(0)`, the pointer off, `uVisibleArea=(1,1)` and `uBufferSize=(682,1200)`. `folded-stripes.webp` uses zero glyph coverage; `folded-stripes-name.webp` uses full glyph coverage and is clipped to the H1 by CSS. Both receive the same crop in the no-WebGL fallback. The supplied PNG informed the colours, fold density and ink fading; its pixels are not used in either render. Instrument Serif Italic is self-hosted from `@fontsource/instrument-serif`.

The retired B (infrared) fallback pair and shader path have been removed. The original folded-stripe pair remains for the fixed A backup.

`marbled-ink.webp` and `marbled-ink-name.webp` use the same render settings with `MARBLED_INK` defined. Their ribbons and grain are procedural; no reference-image pixels are used.

`marbled-disc.webp` and `marbled-disc-name.webp` use the same settings with both `MARBLED_INK` and `DISC_FINISH` defined. Both use the paper's pigment weights, including the red lip, and the same paper-derived concentric tracks and split-colour reflection. The name remaps the pigment palette, including pearl → deep indigo, not the reflection's angle or brightness. Only `marbled-disc-name.webp` was regenerated for that highlight-stop correction. Both are encoded as WebP at quality 90; the paper render is unchanged.

D's marbled-disc pair is the default fallback; C remains explicitly selectable. C/D apply one shared per-load crop to their paper and name images, while A's crop is fixed. Homepage prose and previews use the self-hosted normal Latin 400 face from `@fontsource/instrument-serif`; the artwork name retains the matching italic 400 face and glyph mask.
