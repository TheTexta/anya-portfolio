# CMS and editorial requirements

Round 11 confirms the intended experience for Anya's editors. See the
[implementation gaps](design-coverage.md#round-11-cms-and-editorial-experience)
and the [current editing guide](admin-cms.md). IDs match the interview questions.

## Shared workspace

| ID | Requirement |
|---|---|
| CMS-001 | Retain the [shared workspace](shared-workspace.md), compact masthead, monochrome square controls and Red Hat Display and Text. Keep Anya's public visual language inside content previews. |
| CMS-002 | Offer System, Light and Dark. Remember the editor's choice across visits. Keep the public site independent of that choice. |
| CMS-003 | Use 28px medium page headings, 18px medium section headings, 16px body and input text, 14px semibold field labels and 12px uppercase semibold action labels. Use shared gutters. Standalone targets measure at least 44 × 44px, or 48 × 48px for coarse pointers. |
| CMS-004 | Give immediate feedback and restrained hover and focus cues. Omit decorative motion and entrances. Keep animated portfolio artwork out of the workspace controls. |
| CMS-005 | Use “Projects” throughout the editor in place of “Blog posts”, including links, filters, help, reviews, statuses and accessible names. Keep existing routes and compatible storage names. |
| CMS-006 | Keep Homepage, Projects and Media as the three primary destinations. Account contains View site, Appearance and Sign out. |
| CMS-007 | Use “Biography”, “Selected work” and “Project categories” consistently across the workspace. |
| CMS-008 | Keep one continuous Homepage editor in this order: Biography, Selected work, Contact, Résumé, Project categories. |

## Homepage editing

| ID | Requirement |
|---|---|
| CMS-009 | Show the selected phrase, destination, edit and unlink actions, undo and redo. Remove obsolete preview title, description, image, upload and image description controls. Preserve existing metadata and assets. Hidden optional details must never block unrelated edits. |
| CMS-010 | Remove the retired Contact stills gallery and upload controls from Homepage. Keep saved selections, files, existing delivery paths and Media inspection for eligible registered uploads. Hiding a control grants no deletion or withdrawal authority. |
| CMS-011 | Any biography phrase can target a particular published project, the newest published project in a chosen category or a custom URL. Identify automatic choices explicitly. Preserve existing destinations. Unavailable work renders as plain text. |
| CMS-012 | Keep one paragraph with inline links, plain-text paste and undo/redo. Keep typography, layout and embedded media outside the writing controls. |
| CMS-013 | Autosave homepage changes privately. Retain revision history and allow restoration as a private draft. A saved or restored version leaves the published homepage intact. |
| CMS-014 | Require an explicit action to make changes public. Distinguish private edits, saved drafts and the live version. Typing, saving privately, selecting or uploading a file, previewing and restoring history must leave the public site unchanged. |
| CMS-015 | Before publishing the homepage, list changed sections and material consequences. Offer Publish changes and Cancel. A full preview is optional. Publish only the reviewed changes. |
| CMS-016 | Provide private desktop and mobile previews of the current homepage using public typography, artwork, layout and content rules. Hold the artwork composition stable while editing. Keep editor controls outside the preview. |
| CMS-017 | Offer three ordered placements. Show each selected project's title, category, available preview and effective lead or supporting position. Support accessible reordering and removal. Keep excerpts in Projects and optional placement labels on Homepage. |
| CMS-018 | Retain unavailable selections in place until changed. Explain the public omission and show which available project leads. Allow replacement and removal. A republished project can reclaim its saved position. Distinguish a failed lookup from confirmed withdrawal. |

## Contact and résumé

| ID | Requirement |
|---|---|
| CMS-019 | Keep plain Contact copy, separate destination fields, recognised link words and a live preview. Identify missing required words immediately and explain how to correct the text. |
| CMS-020 | Publish the first verified PDF and the reviewed Contact changes together. Apply `RESUME-004` to supplied and custom copy. Preserve unrelated private edits and their previous public values. A failed or cancelled change must leave both public items unchanged. |
| CMS-021 | Allow independent replacement without publishing other edits. Show the current PDF, selected replacement, local review link and status. Keep the previous verified file available until replacement succeeds. |
| CMS-022 | Offer “Unpublish résumé” with confirmation. Review custom wording before withdrawal and adapt the supplied sentence automatically. Remove the public download and link together. Keep the PDF privately in Media. |

`CMS-020` replaces the former two-step sequence for the first PDF.
Keep pending Biography and Selected work changes private. See the
[editing guide](work-publishing.md#editing) and [public download rules](contact.md#résumé).

## Projects and previews

| ID | Requirement |
|---|---|
| CMS-023 | Retain paragraphs, H2 headings, images, films, inline links, slash commands, undo, redo and accessible block ordering. Keep arbitrary styling and layout controls out of the editor. |
| CMS-024 | Show title and category prominently. Group role, organisation, year and homepage excerpt under Project details. Show useful existing values in the collapsed summary. |
| CMS-025 | Distinguish Draft, Published and Published with changes in the project list. The last state identifies a live project with a newer saved private version. Keep unsaved changes and transfer progress separate from publication state. |
| CMS-026 | Preview the private project at desktop and mobile widths using the public layout, opening order, credits, captions, crop exceptions and actual player. Keep temporary private media access separate from public delivery. |
| CMS-027 | Before publishing, show the title, category, public address, media readiness and impact on Selected work and biography links. Include automatic destinations. Separate blocking errors from suggestions. |
| CMS-028 | Keep Film accessibility as a secondary disclosure with brief guidance. Validate supplied tracks and text. Omitted film captions and transcripts require no warning badge, acknowledgement or publication block. Preserve `MEDIA-023` for stills. |

For `CMS-016` and `CMS-026`, only authorised editors may access private
previews. Do not create public draft URLs. Keep temporary delivery URLs out
of saved content, history, recovery exports and public responses. The CMS
theme applies to the surrounding controls. The preview uses the public design.

## Media, recovery and access

| ID | Requirement |
|---|---|
| CMS-029 | Keep Media as the central library. Support search, filtering, inspection, usage information and project reuse. Explain privacy, processing and availability using recognisable labels. Keep storage identifiers secondary. |
| CMS-030 | Replace only the selected placement. Preserve its caption, other uses, history and originals. Prompt the editor to review the replacement's image description or film text. |
| CMS-031 | Preserve resumable film uploads and accurate progress. Distinguish Uploading, Processing, Ready to preview, Ready to publish and Failed or interrupted. Keep unrelated editing available when safe. |
| CMS-032 | Review the exact item and consequences before permanent deletion. Require explicit unpublication before project deletion. Keep uploaded files when deleting a project. Protect files used by drafts, history or publications, including new homepage drafts and revisions. |
| CMS-033 | Pause publication on a conflict or uncertain save. Preserve local edits. Offer a downloadable recovery copy and a separate view of the latest saved version. Prevent silent overwrites. |
| CMS-034 | Support ordinary editing and publication from 320px. Stack details and wrap actions without clipping controls or losing keyboard or touch access. |
| CMS-035 | Target WCAG 2.2 AA for the CMS with no public artistic exceptions for editor controls. Require keyboard access, visible focus, accessible dialogs and labels, appropriate announcements, high contrast, reduced motion and non-drag alternatives for keyboard and touch. |
| CMS-036 | Keep concise status and recovery text next to the affected task. Retain critical errors until resolved or addressed. Explain disabled actions and give an actionable next step. |

Preserve site-specific editor access, revision checks and the
[media removal safeguards](media-library.md#media-workspace). Changes to the
stored representation require compatibility checks against existing content,
older clients and the rollback reader before release.
