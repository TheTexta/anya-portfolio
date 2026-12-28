# Anya portfolio

Anya Kasuri’s portfolio introduces her work and organisations, with project pages
and an optional protected publishing workspace at `/admin`.

## Features

- A full-screen marbled introduction that recedes with native scrolling, with a Projects dropdown on desktop and a full-screen index on mobile.
- A lead project and up to two supporting stories, followed by an always-visible index of published projects grouped by category.
- Dotted biography links open published projects directly, including without JavaScript.
- A category index with individual project pages, and a résumé download when a PDF is published.
- Protected Homepage, Projects and [Media](docs/media-library.md#media-workspace) workspaces for text, images, résumé PDFs and original films.
  Homepage and Projects support private autosave and reviewed publication.
  Projects offer [draft history and restore](docs/draft-history.md),
  an [in-editor media library](docs/media-library.md) with the shared image
  contact sheet, explicit publication and reviewed permanent deletion of saved,
  unpublished projects from either their editor or the project list. Uploaded files stay
  in the library.
- A [shared admin workspace](docs/shared-workspace.md) with monochrome Red Hat
  typography, compact navigation and an **Account** menu for appearance/sign-out,
  a linked portfolio footer, publishing review, private responsive
  content previews and revision comparison; public styling remains independent.

## Run locally

Use Node.js **22.23.4 or a newer 22.x release** and npm. `.nvmrc` selects Node 22.
From the repository root:

```sh
npm ci
npm run dev
```

Open <http://localhost:4321>. No environment variables or backend credentials are
needed for the bundled portfolio. The CMS defaults to disabled; `/admin` shows a
setup message instead of an unprotected demo.

To work on the public project layout with real published Works, add
`ANYA_DEV_PUBLISHED_WORKS=true`, `SUPABASE_URL` and `SUPABASE_ANON_KEY` to an ignored
`.env.development.local`, keeping `CMS_ENABLED=false` and
`ANYA_PUBLISHING_ENABLED=false`. Restart `npm run dev` after changing environment
files. This opt-in uses anonymous published catalogue reads for `/` and local
`/work/[slug]` links; unknown/unpublished slugs still return 404. In this read-only
mode the homepage previews the newest published Work in each original category
(TVM, Film, Social), without writing CMS selections. Images use the
public image endpoint at the official production origin
`https://anya-portfolio-liard.vercel.app`; film URLs remain the published delivery
URLs. No service-role, R2, video-service or login credentials are needed. Admin,
drafts, uploads and the résumé backend stay disabled. Production builds ignore
this flag, and omitting it preserves the bundled/offline development defaults.

For CMS development, copy [`.env.example`](.env.example) to an ignored `.env` file.
Follow the [activation procedure](docs/admin-cms.md#activation-procedure) for approved
schema/account setup and optional R2 uploads before setting `CMS_ENABLED=true`.
Set `SITE_URL` to the exact local origin. Keep service-role and R2 credentials
server-only; never expose them through `PUBLIC_*` variables or commit them.

## Checks

```sh
npm run doctor        # Read-only local Node/dependency diagnostic
npm run verify        # Lint and diagnostics + unit/isolated integration tests + safe offline build
npm run check         # ESLint, then Astro and TypeScript diagnostics
npm run lint          # Correctness checks for JavaScript, TypeScript and Astro
npm run lint:fix      # Apply ESLint's automatic fixes
npm test              # Unit and isolated integration tests
npm run test:unit     # Same suite as npm test
npm run test:coverage # Node coverage including unexecuted source TypeScript
npm run test:e2e      # Local browser fixtures; Chrome by default
npm run test:postgres # Concurrent transactions in a temporary local cluster
npm run test:player   # Isolated synthetic films and native HLS
npm run test:acceptance # Chromium, WebKit and Firefox journeys
npm run verify:all    # Collect snapshot-specific evidence and visual candidates
npm run report        # Generate coverage and manual acceptance
npm run release:check # Report missing evidence and block incomplete releases
npm run build         # Production build
```

ESLint checks Astro templates and scripts as well as standalone source, scripts
and tests. Type-aware promise checks run for the library, API routes and
middleware. The coverage job inventories TypeScript and checks for reductions.
Astro templates and browser execution require separate evidence. The [isolated film-player suite](docs/film-player.md)
has its own Playwright configuration.

`verify` builds with CMS/publishing disabled, no inherited backend credentials or
local environment files, and fetch/TCP access blocked. It writes local build output;
it is not a deployment or a production-health check. It does not replace the
stronger browser acceptance in CI. See [local operations and outage fallback](docs/local-operations.md).

The isolated private-host retirement requester tests also require Python 3
(standard library only; no Python packages).

[Checks](.github/workflows/checks.yml) runs on pull requests and pushes to `main`
or `fix/ci-*` branches. The `check` job uses the lockfile and covers lint,
diagnostics, tests, a disabled-CMS build and loopback browser acceptance,
including Linux player cleanup. Additional jobs check PostgreSQL, coverage,
macOS playback, cross-browser journeys and visual evidence. CI uses no production
credentials. Regular browser tests use bundled Chromium in CI and Chrome locally.
Fixtures with a request guard block requests outside loopback unless explicitly
intercepted. Fixture-backed failure diagnostics are retained for seven days.
Pull requests to `main` require `check`, `Vercel`, `Repair policy` and
`Repair release`.

If an expected push run is missing, GMK Reviews can dispatch `Checks` on `main`
with the full 40-character commit SHA as `revision`. In `Recovery Anya check`,
match the `Checked out recovery revision` log to the missed commit; the dispatch
itself is attached to `main`. Leaving `revision` blank runs normal manual CI on
the selected ref.

See [local verification](docs/admin-cms.md#local-verification) for browser alternatives
and required test ports. These local tests do not replace approved backend acceptance.

## Architecture and design

- Astro server rendering on Vercel, using TypeScript and vanilla JavaScript
  rather than a frontend framework.
- Production builds use Vercel Web Analytics on public HTML pages. The admin
  workspace and direct résumé downloads don’t send page views.
- The homepage layers a white Source Serif 4 biography over procedural Three.js
  artwork and an SVG wordmark from 640px. E uses the pearlescent print.
  All old `?variant=` links open this same homepage.
- `src/components/WorksEdition.astro` renders [Selected work](http://localhost:4321/#selected-works)
  when selections are available. The [All projects index](http://localhost:4321/#all-projects)
  remains visible even when empty. Use the published Works development option above to see populated examples locally.
- Configure the featured projects in **Homepage → Case studies**. The Projects
  label stays fixed as readers scroll.
- **Homepage → Contact** edits the `#contact` paragraph, email and LinkedIn
  destinations. The résumé link appears only when a published PDF is available.
  Pink and violet shadows follow the pointer over the text. The photo trail is
  retired. [Contact stills](docs/admin-cms.md#image-lifecycle) remain stored after the gallery controls were removed.
- The optional CMS uses Supabase Auth/Postgres with site-specific editor access
  and separate private/published R2 image storage.

## Documentation

- [CMS guide](docs/admin-cms.md): editing, authorization, uploads, setup gates,
  recovery, and recorded deployment/acceptance evidence.
- [Shared workspace](docs/shared-workspace.md): authoring improvements, host/theme
  boundaries and server-only shared-access shadow comparison.
- [Project publishing](docs/work-publishing.md): categories, résumé, project editor, shared film service and rollout.
- [Media release gates](docs/media-library.md#media-workspace): inspection can ship
  with file removal disabled; film-service upgrades precede separately enabling
  removals, not inspection-only app deployment.
- [Local operations and outage fallback](docs/local-operations.md): verification,
  read-only diagnostics and the five-minute public-prose-only outage limit.
- [Design system](DESIGN.md) and [product scope](PRODUCT.md).
- [Requirements and coverage](docs/design-coverage.md): interview decisions, implementation, automated checks and manual sign-off.
- [Selected work and projects](docs/projects.md) and [film playback](docs/film-player.md): component rules, exceptions and verification.
- [Image sources and attribution](src/assets/SOURCES.md).
