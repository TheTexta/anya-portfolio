# Public accessibility and recovery

Round 10 is confirmed. The [coverage register](design-coverage.md#round-10-accessibility-and-recovery)
tracks current evidence and outstanding checks. The numbers follow the
interview. Question 2 resolves the existing `ART-007` decision.

## Reading, focus and motion

| ID | Acceptance criteria |
|---|---|
| ACCESS-001 | Target WCAG 2.2 AA on public pages. Retain the stricter 44 × 44px minimum for standalone actions and existing motion rules. Document the exceptions below and their impact. Make no claim of full conformance. |
| ART-007 | Preserve the existing artwork, lettering and navigation treatment over the print. Accept the known loss of contrast in pale areas. Apply no darkening, backing or luminance constraint to the live composition or poster. Continue reporting measured contrast. |
| ACCESS-003 | Outside that exception, require at least 4.5:1 for normal text and 3:1 for large text and meaningful interface graphics against adjacent colours. Pale decorative rules may remain where they carry no information by themselves. |
| ACCESS-004 | Preserve editorial type, leading and wrapping. Where an inline link's focus outline crosses adjacent text, draw it closer to the letters on each line. Keep the immediate 2px outline distinct from the underline. Retain `FOCUS-002` elsewhere. |
| ACCESS-005 | Place “Skip to content” before the header. Reveal it on keyboard focus. Move focus to the biography on the homepage and the article on project pages. The next Tab continues within the destination. Finishing page load must preserve that focus. |
| ACCESS-006 | Reveal the entire focused control and its outline, including inside long menus and below sticky headers. Preserve the surrounding scroll position where possible. |
| ACCESS-007 | Keep the existing artwork without a separate pause control. Retain the static system reduced-motion path, live preference changes and suspension when hidden. |
| ACCESS-008 | Add no public motion toggle for automatic homepage previews. Retain the existing stills policy for reduced motion, Save-Data, touch and narrower screens. Keep deliberate project playback available. |
| ACCESS-009 | Follow the operating system. Store no visitor motion preference. A settled opening may still be remembered for history navigation under `INTERACT-004`. |
| ACCESS-010 | Authored film captions remain optional, including for meaningful sound and speech. Preserve validation and playback of supplied tracks under `PLAYER-021`. |
| ACCESS-011 | Film transcripts and visual descriptions remain optional. Preserve supplied transcripts under `PLAYER-022`. Keep meaningful alt text mandatory for non-decorative stills under `MEDIA-023`. |
| ACCESS-012 | Hide decorative art, wordmark and duplicate lettering from assistive technology. Expose the textual homepage H1 and real links once. |

`ART-007`, `ACCESS-007` through `ACCESS-009` and `ACCESS-010` through
`ACCESS-011` record the approved limits. Visitors may have difficulty reading
the print, stopping automatic movement or following a film without sound or
vision. Report these effects even when the approved design passes its visual
checks. The exceptions do not extend to unrelated text, player controls or
missing descriptions for meaningful images.

## Outages and media

| ID | Acceptance criteria |
|---|---|
| ACCESS-013 | On transport or server failure, reuse only public biography prose confirmed less than five minutes ago. Never extend that window on fallback. Exclude stale links, previews and Contact details. Show which sections are unavailable. Denied, invalid or missing records cannot supply cached copy. With no safe biography, return a recovery page. |
| ACCESS-014 | Match the [résumé recovery pages](contact.md#résumé). Use a short heading, one explanatory sentence, a relevant way back and Retry for temporary failures only. Keep the correct HTTP status. Omit visible diagnostic codes and decorative graphics. |
| ACCESS-015 | Return 404 for a missing project. Use “Project not found”, explain that it may have moved or been removed and link to `/#all-projects` as “All projects”. Treat temporary read failures as 503 with Retry. |
| ACCESS-016 | Keep the directory heading and location when the catalogue is unavailable. Explain the outage and offer Retry. Use the separate empty message without Retry when there are no publications. Cover the permanent index and both menus. |
| ACCESS-017 | If a meaningful project image fails, retain known space, its description and any documentary caption. Offer Retry without a broken-image icon. A decorative image can disappear silently. Keep independent caption text. Featured previews retain `WORK-013`. |
| ACCESS-018 | Record intrinsic image dimensions and reserve the correct space before decoding. Respect natural proportions and approved crop exceptions. Use a conservative fallback for older records without dimensions. |
| ACCESS-019 | Verify PDF bytes at publication and download. Use a lightweight homepage availability check to suppress known-missing files. Avoid a full PDF read per visit. Preserve anonymous public reads and `RESUME-005` recovery for late failures and withdrawals. |
| ACCESS-020 | Announce useful loading and recovery updates politely and important failures promptly. Avoid routine animation announcements and duplicate messages. Background updates preserve focus. |

## Viewing conditions and release

| ID | Acceptance criteria |
|---|---|
| ACCESS-021 | Honour forced colours and high-contrast settings. Preserve system foreground, background, recognisable links, visible focus and usable controls. Suppress decorative artwork and ink when they interfere. |
| ACCESS-022 | Test 200% text enlargement and 400% zoom from 1280px, equivalent to a 320 CSS pixel layout width. Include full Contact copy, long titles, open menus and film controls. Allow vertical growth without reducing type or losing content or actions. |
| ACCESS-023 | Keep server-rendered reading, images, project pages, native navigation, Contact, downloads, existing disclosures, static art and browser-supported native film controls usable without scripts. No parallel implementation is required for custom players, streaming adapters, previews, interactive artwork or animated menus. |
| ACCESS-024 | Block release for inaccessible navigation, keyboard traps, obstructed focus, unreadable essential text, missing required alternatives and unrecoverable critical actions outside the approved exceptions. Record subjective refinements separately. Further exceptions require explicit owner approval. |
