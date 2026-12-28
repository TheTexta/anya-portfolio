# Round 9 local evidence

Historical results before the accessibility and CMS changes.

Run `npm run verify`, `npm run test:e2e` and
`npx playwright test --config tests/player/playwright.config.ts` in this
checkout. The player suite needs FFmpeg, Chrome and Playwright WebKit.
Set `ANYA_ADOPTION_PHASE` and `ANYA_ADOPTION_EVIDENCE` to include the CMS capture. Use separate
loopback ports and output directories if another checkout is running tests.

Local results for Rounds 1 through 9 on 2026-12-27. The shared infrastructure
and hosted cleanup results below carry forward from Round 7. The canonical
and vendored player files matched. At that point, `design-coverage.test.ts`
checked the first nine rounds and the four earlier component maps.

| Check | Result |
|---|---|
| Lint, Astro checks and offline build | Passed. Vite warned about minified chunks above 500 kB. |
| Unit and local database tests | 95 passed, including private history, restore, publication snapshots, both Contact publication orders and Unicode link boundaries. Concurrent database sessions remain untested. |
| `npm run test:coverage` | 80.04% lines, 84.81% branches and 82.49% functions for TypeScript loaded by Node. This excludes browser execution and Astro templates. |
| Full browser suite | 148 project tests passed with the optional CMS capture, including 600 characters at 200% and Back in long menus. Local fixtures and Chrome. Artwork checks use software WebGL (SwiftShader) and explicit fallback paths. The Astro development toolbar logged failed audit fetches during fixture tests. |
| Player suite | 50 passed, including Chrome, WebKit HLS, simulated touch, timed cue decoding, a failed track, fullscreen, Retry and live motion preferences during deliberate playback. An earlier run logged a cancelled WebKit import during admin navigation. A focused trace located it in Astro's development toolbar. The final run passed without that error. |
| Shared infrastructure | 413 tests and `npm run assets:check` passed. Both player files match the canonical source byte-for-byte. |
| Player fixture cleanup | Two normal teardowns left no media behind. Both hosted Linux tests stopped at their platform assertion on macOS. Interruption and timeout cleanup remain unverified locally. |

**Round 9 baseline:** Code, editorial rules and standing instructions
addressed 170 of the original 171 IDs. Round 10 accepts the existing
`ART-007` treatment as an exception. See [current coverage](design-coverage.md)
for the expanded scope.

**Round 9 test mapping:** 161 IDs appeared in rows that named an automated suite.
That includes partial coverage. Nine rely primarily on human review and
one awaited the artwork decision. Cross-reference the individual rows for what each test
actually measures.

**Failing automated checks:** None in the final local suites above. The
artwork contrast exception and focus conflict are recorded separately.

**Failures reproduced and fixed:** Direct publication accepted missing
links, a withdrawn file could show Retry, live motion changes displaced the
first project, and Back could leave a focused link outside a long menu or
replay the opening. See `publishing-database.test.ts`, `resume`,
`artwork-rendering` and `entry-nav` for the regression checks.

**Open findings:** `STYLE-002` still needs a sitewide contrast review and
approved visual baselines. The 2px focus outline with 4px offset meets the
specified geometry but overlaps neighbouring text in the tight editorial
paragraphs (`FOCUS-002`, `CONTACT-003`). `ACCESS-004` requires a closer outline.
`RESUME-001` relies on publication of a verified upload. The homepage checks
the public publication flag. A file that becomes unreadable after publication
can still be linked until withdrawal. Delivery verifies the current bytes
and handles failure or withdrawal without returning a corrupt attachment.

**Human review:** `CORE-001`, `CORE-002`, `CORE-006`–`CORE-008`, `TYPE-002`,
`COLOR-003`, `GRID-005` and `ART-004` rely primarily on judgement. Other
rows pair automatic checks with [manual acceptance](manual-acceptance.md). A test of
dimensions, timing or pixels cannot approve the visual direction.

The clean verification checkout used locked dependencies. A copy that
included the ignored `.github/modernize/.runtime/agent-hooks` directory
failed lint with 18 errors in the generated hook. No hook or lint rule
was changed. CI and production acceptance have not run.

Compared the introduction and open navigation at 390, 768 and 1440px.
Round 9 adds paired introduction, Contact, keyboard focus and unpublished
résumé captures at 390, 640 and 1440px with the same reduced-motion poster.
At 390px, left alignment removes the large gaps between words. At 640px
both paragraphs remain justified. The desktop credit now occupies 44px.
The focus collision is visible at all three widths.

**Artwork diagnostic, approved exception `ART-007`:** In Chrome, capture the biography
with white type, black type and hidden type on the same static fallback.
Use only pixels where switching type colour changes all three channels by
at least 245 of 255. Compare white with the underlying poster's relative
luminance at those locations. The lowest sampled ratios were 1.57:1 at
390px, 1.54:1 at 640px and 2.88:1 at 1440px. All three fall below 3:1.
This samples the fixed poster, not every generated composition. Include
navigation, moving reflections and live ink in the eventual acceptance test.
White on undiluted `#FF5C8F` is 2.92:1 and on `#FFFAFF` is 1.03:1.
Even an exact palette match cannot guarantee readable white type. The
two pale directory rules are decorative and should carry no meaning alone.

The local comparison at `.impeccable/review/round-9/index.html` includes
24 full-size frames and a short recording of the desktop menu, underline
and Contact ink. The evidence directory is ignored by Git.

Inspected captioned synthetic footage at 320, 390 and 1440px inline and
960 × 540px fullscreen. At 320px the time wraps within its row. The
fullscreen cue clears the control strip. Verify longer timecodes, native
caption preferences and multilingual line breaks on physical devices.

Browser geometry checks compare the same content at multiple widths.
`project-layout` also compares screenshot pixels against an uncropped
portrait and its white margins. Review the actual work separately. The
fixture's plain poster and intentionally unavailable stream exercise the
error state. The player suite uses playable synthetic footage.
