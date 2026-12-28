# Anya portfolio

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Astro, TypeScript, Tailwind CSS and npm. The private editor uses ProseMirror
and BlockNote. Vercel connects it to Supabase, R2 and the shared film service.

## Product Purpose

Introduce Anya Kasuri through her own words. Let visitors judge her work
through selected projects and films, browse the full directory and contact
her about opportunities.

## Capabilities and Constraints

- [Homepage](docs/portfolio.md). Keep the supplied introduction as the offline
  fallback. The marbled opening recedes into the [approved frame](https://www.figma.com/design/P5gauYoTKwX8KMVYytOVHu/Anyas-site?node-id=0-1).
  Preserve the reader's place across [navigation](docs/interactions.md).
- [Selected work and projects](docs/projects.md). Homepage editors choose
  placements. Project editors own the stories, media and excerpts.
  Check [publishing compatibility](docs/work-publishing.md#project-details-and-release-order)
  before changing either reader.
- [Film playback](docs/film-player.md#shared-source). Keep Anya's playback
  choices local. Distinguish timed text, editorial captions and transcripts.
- [Contact](docs/contact.md). Visitors can email Anya, open LinkedIn or
  download her published résumé.

## Public accessibility and recovery

Target WCAG 2.2 AA. The [approved exceptions](docs/accessibility.md) prevent
a full conformance claim.

## Private editorial workspace

Use the [editor requirements](docs/cms-requirements.md) for decisions and
the [editing guide](docs/admin-cms.md) for current workflows. Verify private
previews with an editor and a denied reader. Check the public version after
autosave, restore and publication. Preserve retired data.

## Verification and release

The [requirements report](docs/design-coverage.md) separates implementation,
verification and owner acceptance. See [release decisions](docs/verification.md).

## Evidence on Hand

- Introductory copy and destinations: <https://linktr.ee/anyakasuri>.
- TVM: <https://www.tvmtelevision.com/>.
- Post-Credits: <https://www.tvmtelevision.com/post-credits>.
- McGill Wine Society: <https://www.instagram.com/mcgillwinesociety/>.
- Typeface: <https://rsms.me/inter/>.
