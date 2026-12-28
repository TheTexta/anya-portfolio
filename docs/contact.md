# Contact, résumé and footer

Round 8 defines the homepage ending, the shared biography alignment and
the public résumé download. The owner confirmed these requirements.
See the [coverage register](design-coverage.md#round-8-contact-résumé-and-footer)
for local evidence. The approved Contact references are
[91:275](https://www.figma.com/design/P5gauYoTKwX8KMVYytOVHu/Anyas-site?node-id=91-275)
and [91:294](https://www.figma.com/design/P5gauYoTKwX8KMVYytOVHu/Anyas-site?node-id=91-294).

## Closing paragraph

| ID | Requirement |
|---|---|
| CONTACT-001 | Close with a black paragraph on white, generous space and inline links. Omit a visible heading, form, social icons and call-to-action buttons. |
| CONTACT-002 | Centre the paragraph in at least the stable viewport height minus the actual sticky header and visible footer. Let the page grow and scroll when needed. |
| CONTACT-003 | Match the biography's grid and 1200px cap. Use upright Source Serif 4 at 400, automatic optical sizing, unit leading and the same responsive scale with 36px phone and 64px desktop references. |
| CONTACT-004 | Left-align both biography and Contact below 640px. Justify both at wider sizes where readable. This refines `TYPE-005` and replaces the 352px threshold. |
| CONTACT-005 | Recommend 100 to 200 characters in the editor. Keep the 600-character maximum. Never clip, truncate or shrink long copy to fit. |
| CONTACT-006 | Support email, LinkedIn and an optional résumé. |
| CONTACT-007 | Place links in sentences. Keep punctuation outside links. Dots join on hover or visible focus. Keyboard focus also gets an outline. |
| CONTACT-008 | Require visible email and LinkedIn links before publication. Identify and highlight each missing destination in the editor. Leave the author's wording intact. |
| CONTACT-009 | Use a native `mailto:` link. Omit a separate copy button. |
| CONTACT-010 | Open LinkedIn in the current tab by default. Preserve browser link controls. |

## Pointer effect

| ID | Requirement |
|---|---|
| CONTACT-011 | Keep the black letters stationary and legible. Pink and violet impressions follow the pointer. |
| CONTACT-012 | Limit each colour's displacement to 6px. Settle within 520ms of the last movement. Violet lingers slightly longer. |
| CONTACT-013 | Respond only to deliberate pointer movement near text. Ignore idle time, page entry, scrolling, dragging and text selection. Clear impressions when the page becomes hidden. |
| CONTACT-014 | Use static text for touch, keyboard-only interaction, reduced motion and forced colours. Keep decorative copies out of the accessibility tree and preserve selection, links and focus. |
| CONTACT-015 | Retire the public photo trail permanently. Preserve existing assets and records. [CMS-010](cms-requirements.md#homepage-editing) also removes the read-only gallery from the intended editor. |

## Résumé

| ID | Requirement |
|---|---|
| RESUME-001 | Show the link only for a published, verified PDF. Keep the sentence complete without it. Omit placeholders and disabled controls. [ACCESS-019](accessibility.md) specifies verification at publication and download plus a lightweight homepage availability check. |
| RESUME-002 | Download through `/resume` as an attachment named `Anya-Kasuri-Resume.pdf`. Retain file verification. |
| RESUME-003 | Link “résumé”. Explain the PDF download in an accessible description. Omit visible format labels and icons. |
| RESUME-004 | Adapt the supplied default paragraph automatically. When a PDF is published, require explicit placement in custom copy. Never append a sentence to custom copy. |
| RESUME-005 | Distinguish an unpublished résumé from a temporary failure, including changes between lookup and delivery. Explain each on white and link to `/#contact`. Offer Retry only for temporary failures. |

[CMS-020 through CMS-022](cms-requirements.md#contact-and-résumé) cover
coordinated first publication, independent replacement, and confirmed withdrawal.

## Credit

| ID | Requirement |
|---|---|
| FOOTER-001 | Show the credit below Contact on the homepage only, starting at 1024px. Keep the project ending in `PROJECT-024`. |
| FOOTER-002 | Link “Designed by dextery.dev” to `https://dextery.dev/`. |
| FOOTER-003 | Centre 14px medium Inter horizontally and vertically in a 44px-high target. Keep the background white and omit a border. Account for the full height in `CONTACT-002`. |
| FOOTER-004 | Use the directory's plain-link underline on hover or visible focus. Keep a separate focus outline and immediate reduced-motion feedback. Omit a permanent underline, icon and colour change. |
