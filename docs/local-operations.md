# Local operations and outage fallback

## Local commands

- `npm run doctor` reads the Node version, manifests and installed direct-package
  versions. It requires Node `>=22.23.4 <23` and matches dependencies against
  `package-lock.json`. It does not load environment files, execute dependency code,
  access credentials, install packages, probe a backend or change files. A failure
  exits nonzero; it is not evidence that a production service is unhealthy.
- `npm run verify` runs feature integrity, import and registry checks,
  ESLint, Astro diagnostics, the unit and isolated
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

## Reproduce a verification report

Use a clean checkout with `npm ci`, Node from `.nvmrc`, FFmpeg, and PostgreSQL
server tools on `PATH`. Use an unprivileged account. The database tests start
an isolated cluster on a private socket. They never accept a database URL.
Install the locked browser engines with `npx --no-install playwright install chromium firefox webkit`.
Set `PLAYWRIGHT_CHANNEL=chromium` to use the bundled Chromium build.

1. Run `npm run verify:all`. Allow exclusive access to ports 4322, 54329,
   4338, 54338, 4428 and 54428. The runner saves evidence under
   `.impeccable/review/verification/<snapshot>/`. Copy that directory and
   `test-results/` before rerunning to preserve traces and image attachments.
2. To repeat one job, run `node verification/run.mjs postgres`. Other job names
   are `verify`, `coverage`, `browser`, `player`, `acceptance` and `candidates`.
3. Run `npm run report` to regenerate the [report](design-coverage.md) and
   [manual checks](manual-acceptance.md). Compare the snapshot hash before
   using evidence from another checkout. Keep private media and recordings local.
4. Record human decisions in `reviews.json` in that snapshot directory.
   Use the requirement ID as the key. Each value needs `revision` matching
   the report hash, `reviewer`, `environment`, `result` set to `approved` or
   `rejected`, an `evidence` filename in the same directory and its `sha256`.
   For `VERIFY-031`, record the change `author` separately from the independent
   reviewer. Check identities and original decisions before importing records.
   For `VERIFY-020`, `VERIFY-023` and `VERIFY-031`, also record the
   `sharedRevision` printed by the successful shared `--validate` command
   below. This identifies the infrastructure and all six consumer revisions
   and working trees. Changes require fresh review.
5. Run `npm run release:check -- --workspace "$workspace"`. Missing jobs, stale evidence, failed, flaky,
   or skipped checks, and pending implementation or acceptance block release.
   Obtain separate authorisation for production changes.

Run `node verification/run.mjs visual` after owner approval. It compares
against `tests/acceptance/approved/<platform>/visual/` with snapshot updates
disabled. The `candidates` job writes to `test-results/acceptance/` and never
satisfies comparison. Review paired frames, changed IDs, and reasons with the
owner before installing references. Include the seven artwork frames in review.

Use the same software Chromium settings for candidates and comparisons.
Full rasterization prevents a faint pixel from the Projects heading remaining
at its loading position after the category message clears. Compare every pixel
at the original scale. Keep the live WebGL checks separate.

Keep independent job records for CI and Linux cleanup under `ci.json` and
`linux.json` in the evidence directory. Each record uses the same `revision`,
the observed `status`, `environment`, `detail` with a reference to the run,
`evidence` (the supporting JSON filename in that directory), and `sha256` (its
lowercase SHA-256 digest). The supporting JSON must identify the `job`
(`ci` or `linux`), `revision`, `status`, `run` reference, one-based
`attempt`, prior `attempts` and `suites` keyed by test path. Copy `run`,
`attempts` and `suites` into the job record. Include `tests/player/cleanup.test.ts`
in `linux`. Use an empty suites object for aggregate checks without mapped
tests. Check the source run, tested revision, and all previous attempts
before import. Local file
checks cannot authenticate a remote runner or detect withheld attempts.
An earlier failure followed by a pass counts as flaky; interrupted or skipped
attempts stay blocked. Keep the original failure trace
and document the cause before a repeat. A quarantine needs an owner,
expiry, and substitute evidence. Privacy and integrity failures always block.

### Record shared verification

Use a trusted temporary workspace with `dextery-infrastructure` and its six
consumer checkouts as siblings. Its Anya checkout must match the primary
checkout's snapshot. Generated coverage and acceptance reports may differ
between the two checkouts. Keep the fleet workspace's files fixed after running
the fleet checks because the fleet verifier checks its working trees.
Install the locked infrastructure and consumer dependencies. Prepare two
disposable loopback PostgreSQL databases named `video_tests` and
`inventory_tests`. Install the service prerequisites listed in the
infrastructure video README, including FFmpeg, Docker Compose, and qpdf.

From the primary Anya checkout, run the following commands. Set `fleet` to
the `Evidence:` directory printed by the fleet run and `workspace` to the
parent directory of its checkouts.

```sh
VIDEO_TEST_DATABASE_URL='postgresql://fixture@127.0.0.1:55432/video_tests' \
LEGACY_INVENTORY_TEST_DATABASE_URL='postgresql://fixture@127.0.0.1:55432/inventory_tests' \
  node verification/run.mjs shared --workspace "$workspace" --fleet "$fleet"
node verification/run.mjs shared --workspace "$workspace" --validate
npm run report -- --workspace "$workspace"
npm run release:check -- --workspace "$workspace"
```

The first command rechecks the saved fleet receipt without rerunning browsers.
It then runs the full video service suite and `npm run verify:shared` in the
temporary workspace. Use the ports and user for your disposable databases.
The two database URLs are required only when collecting evidence.

The collector saves `shared.json`, the original receipt and its artifacts,
and both test results under the primary checkout's snapshot directory.
Validation rechecks the fleet receipt through infrastructure's verifier,
compares the service cases with the fleet's cases, and checks the committed
delivery result. Run the report without `--workspace` when the fleet
checkouts are unavailable. It still generates both reports; saved shared
evidence cannot pass without revalidation.

Keep previous attempts and their files. If a collector was killed and left
`shared.lock` in the snapshot directory, remove that empty directory after
confirming the collector has stopped. The recorded interrupted attempt
remains a blocker. These are local, unsigned records.

`npm run test:coverage` includes unexecuted TypeScript in `src`, excluding
declarations. It runs `dev-published.test.ts` separately and requires it to
pass. Vite and tsx compile the same files differently. Merging their offsets
made coverage depend on whether the checkout path contained spaces. Only tsx
execution counts toward Node coverage. `node verification/run.mjs coverage` checks this inventory and
compares lines, branches and functions with `verification/coverage.json`.
Review changes to the inventory and explain any reduction before changing
that file. Record the reason, old measurements and new measurements in the
change review. Report browser behaviour and Astro layouts using separate browser
checks. The [earlier measurements](round-9-evidence.md) covered loaded modules
only. Never compare percentages across these different inventories.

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
