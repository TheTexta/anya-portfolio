# Anya portfolio

Anya Kasuri’s portfolio introduces her work and organisations, with project pages
and an optional protected publishing workspace at `/admin`.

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

Run `npm run verify` for local checks and an offline build. The retirement
requester checks require Python 3 with its standard library. For browser,
database, playback and release checks, follow the
[verification procedure](docs/local-operations.md#reproduce-a-verification-report).
See the [CI workflow](.github/workflows/checks.yml) for hosted checks.
Keep production credentials out of CI. Failure diagnostics last seven days.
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

- Production builds use Vercel Web Analytics on public HTML pages. The admin
  workspace and direct résumé downloads don’t send page views.
- Use the published Works development option to preview
  [Selected work](http://localhost:4321/#selected-works) and
  [All projects](http://localhost:4321/#all-projects) locally.
- The CMS requires site-specific editor access and separate private and
  published R2 image storage. Retired [Contact stills](docs/admin-cms.md#image-lifecycle)
  remain stored.

## Documentation

- [CMS guide](docs/admin-cms.md): editing, authorization, uploads, setup gates,
  recovery, and recorded deployment/acceptance evidence.
- [Shared workspace](docs/shared-workspace.md): authoring improvements, host/theme
  boundaries and server-only shared-access shadow comparison.
- [Project publishing](docs/work-publishing.md): categories, résumé, project editor, shared film service and rollout.
- [Draft history](docs/draft-history.md): restore a revision or review permanent deletion.
- [Media release gates](docs/media-library.md#media-workspace): inspection can ship
  with file removal disabled; film-service upgrades precede separately enabling
  removals, not inspection-only app deployment.
- [Local operations and outage fallback](docs/local-operations.md): verification,
  read-only diagnostics and the five-minute public-prose-only outage limit.
- [Design system](DESIGN.md) and [product scope](PRODUCT.md).
- [Requirements and coverage](docs/design-coverage.md): interview decisions, implementation, automated checks and manual sign-off.
- [Selected work and projects](docs/projects.md) and [film playback](docs/film-player.md): component rules, exceptions and verification.
- [Image sources and attribution](src/assets/SOURCES.md).
