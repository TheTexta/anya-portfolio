# Anya Kasuri

## Changing an approved design

Read [PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md) and the
[requirements register](docs/design-coverage.md) for the affected page.
Follow the latest confirmed interview decision, then the documented requirement
and its exceptions, then approved Figma references. Code and tests describe the
current result. Flag conflicts before changing behaviour and wait for approval.
Keep public, private editor and shared player requirements separate.

Keep each requirement ID stable. Update its component spec, implementation and
test references together. Test measurable changes with local fixtures and
compare matching screens. Record subjective checks and missing evidence in the
registry. Preserve stricter checks until the owner changes the requirement.

Edit [registry mappings](verification/registry.json) and the linked specifications.
Regenerate coverage and manual acceptance with `npm run report`. Follow the
[verification decisions](docs/verification.md). The owner must approve changes to
direction, interaction models, editorial ownership, architecture, requirement
lifecycle, exceptions, baselines, and release rules. Require independent review
for substantial changes. Release eligibility never authorises deployment.

Maintain one public homepage. Legacy query strings resolve to E. For artwork,
check the actual WebGL path and poster path separately and review changes to
the seven reference frames. When reviewing contrast, motion, media alternatives
or release blockers, apply the [public accessibility exceptions](docs/accessibility.md).
Report their impact separately. Keep `ART-007` limited to the existing artwork.

For [film playback](docs/film-player.md), edit the canonical implementation
in `dextery-infrastructure/video/client` and verify both vendored files
byte-for-byte. Keep project playback policy in `src/lib/project-playback.ts`.
Do not enable it implicitly for other consumers. Keep timed text, documentary
captions and transcripts distinct across editing, history and publication.

For changes to featured work, project pages or publishing, check
[project requirements](docs/projects.md) and the
[reader compatibility notes](docs/work-publishing.md#project-details-and-release-order).

For CMS changes, compare the [confirmed editor requirements](docs/cms-requirements.md)
with the [current workflows](docs/admin-cms.md). Check private previews with
an editor and a denied reader. Verify public snapshots independently after
autosave, restore and publication. Preserve legacy data when retiring controls.

## Research for new visual directions

When the brief calls for a new visual direction here, research relevant public
examples automatically before recommending options. Skip external research for
routine fixes, approved designs and extensions of established patterns unless
requested. Keep private material and unreleased client details out of searches.

Read PRODUCT.md and DESIGN.md. For public work, study editorial film portfolios,
motion-led typography and project indexes. Evaluate how the marbled introduction
hands attention to the work, including navigation on touch screens and the
experience with reduced motion.

Link the examples you actually inspected. Explain which design decision each
informs and what would conflict with this site's identity. If browsing is
unavailable, say so and distinguish existing references from new research.
Give a short written comparison with a recommendation. Wait for my choice
before prototyping only the selected direction.
