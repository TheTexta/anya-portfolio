# Local operations and outage fallback

## Local commands

- `npm run doctor` reads the Node version, manifests and installed direct-package
  versions. It requires Node `>=22.23.4 <23` and matches dependencies against
  `package-lock.json`. It does not load environment files, execute dependency code,
  access credentials, install packages, probe a backend or change files. A failure
  exits nonzero; it is not evidence that a production service is unhealthy.
- `npm run verify` runs `check` (ESLint and Astro diagnostics), the unit/isolated
  integration suite, then `build:offline`. Browser tests remain a separate
  acceptance step.
- `npm run build:offline` builds locally with CMS, publishing and published-Works
  development reads disabled. Its child process receives a small OS-environment
  allowlist, not inherited credentials, feature flags or `NODE_OPTIONS`. Astro/Vite
  environment-file loading is disabled. A preloaded guard rejects fetch and TCP
  connections, including loopback, rather than retrying a production dependency.
  Telemetry/update checks are disabled. This is a build check, not a deployment or
  an OS-level network sandbox.

Generated Vite caches stay under this checkout's `.astro/`, not shared or symlinked
`node_modules`. Build output still uses local `.astro/`, `dist/` and `.vercel/`;
coordinate disk space before running verification/builds in multiple worktrees.
Neither command installs dependencies. The existing CI remains stronger: locked
installation, diagnostics, isolated tests, disabled-CMS build and loopback browser
acceptance. Do not replace that pipeline with a narrower local check.

## Public outage fallback

The homepage always attempts an anonymous read of the public
`anya_portfolio_content` row first. A successful, parsed response refreshes one
process-local snapshot containing **only biography text segments**, without link
IDs. No full document, HTML response, navigation index, article, draft, image/video
reference, contact-still selection, selected-project slug or résumé link is cached.
The HTTP response remains `Cache-Control: no-store`; this adds no browser/CDN cache.

Only transport failure or an upstream 5xx response can use the snapshot. Its age
must be strictly below **300,000 ms**, measured monotonically from the start of the
successful source read. Outage requests never extend the lifetime. Missing rows,
access denial, bad configuration and malformed content fail closed and discard the
snapshot; they are not outages eligible for fallback. Changing backend/anonymous
client configuration or disabling the CMS also discards it. Cold instances and
expired snapshots return 503 rather than replaying the bundled source biography.

`/work/[slug]`, publication/navigation reads, image/video delivery and résumé
checks remain live-only, with their existing access/publication checks. A withdrawn
or private project cannot be reintroduced from a cached publication, title, slug
or media URL. Fresh successful auxiliary reads may still appear alongside fallback
prose; failed ones are omitted through the existing homepage behavior. `/admin`
continues using the uncached reader after its editor guard, with private/no-store
headers. No draft or authenticated response can populate the public snapshot.

Publishing homepage edits invalidates this process's copy before and after the
mutation, including pending older reads. This is **not a distributed cache or a
durable backup**: other warm instances cannot observe edits during an outage and
may show the previously public biography prose for the remaining five-minute
window. This exception is only for that explicitly public copy, not withdrawable
projects, drafts or media. Immediate global retraction of biography prose during a
backend outage cannot be guaranteed by a process-local fallback; if required,
disable the fallback in application code and release through the normal approval
gate rather than extending caching to publication-sensitive data.

## Offline evidence

`tests/public-copy.test.ts` covers text-only projection, five-minute expiry,
non-sliding age, immediate successful replacement, configuration separation,
non-outage eviction and in-flight invalidation. The mocked-Supabase integration
test confirms anonymous reads, uncached editor reads, missing/forbidden/malformed
eviction and live-only withdrawn projects/résumé. `tests/local-commands.test.ts`
checks environment isolation, the network guard and the stronger CI contract.
These tests use no production credentials or production endpoints.
