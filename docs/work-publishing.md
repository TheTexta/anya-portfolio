# Project publishing

The homepage biography continues to use the original [paragraph CMS](./admin-cms.md).
The additional publishing features are gated by `ANYA_PUBLISHING_ENABLED=true`
and `CMS_ENABLED=true`. With work publishing off, the index contains the three
initial categories, no posts, and the `resume` link explains that a PDF hasn't
been published. Nothing needs production credentials
to render the bundled homepage.

## Editing

- **Homepage:** edit the biography and its inline previews. Add, rename or reorder
  categories; when removing a category with posts, choose their new category.
  Review the selected PDF before choosing **Publish résumé**. The homepage `resume`
  link at `/resume` then downloads the file from `/api/publishing/resume`. PDFs and post images can be up
  to 4 MiB; the video picker shows the film service's separate size and format limits.
- **Blog posts:** create a draft, select a category, then write in ordered
  paragraph, heading, image and video blocks. Give images descriptions. Saving
  a draft or privately previewing it does not update the public page.
- **Publish / Update published post** commits a snapshot. A post has one stable
  `/work/<slug>` address regardless of title or category changes. Unpublishing
  removes it from the index and that address, while keeping the draft.
- **Films:** reselect the same original to resume an interrupted upload. The post
  can be edited and saved while processing. Its video blocks must be ready to
  play before publication. If a long private preview expires, use **Refresh
  private playback** to continue from the same position without reloading the draft.

## Service and storage

The database migration is `supabase/migrations/202612070001_anya_work_publishing.sql`.
It extends Anya's existing CMS schema and membership; it does not grant editor
access. Public reads expose category names/order, live snapshots, and whether a
résumé exists. The protected Astro routes check the current Anya editor before
using the server-only database client for drafts or mutations.

Post image originals, normalized image derivatives and PDFs remain in the private
R2 staging bucket. Astro serves an image only when a current published snapshot
references it, and the résumé route resolves the current verified PDF. Do not
configure object expiry on these persistent `work/` keys. Replaced files can be
retained privately for recovery. They are not part of the legacy public
`previews/*.webp` route.

The film service, worker and canonical browser upload code live in the private
`dextery-infrastructure/video/` directory. Configure `ANYA_VIDEO_API_URL` and
`ANYA_VIDEO_API_TOKEN` on the Astro **server**. Use a token and private video
bucket dedicated to Anya. The browser receives only per-part upload URLs,
short-lived private preview URLs, and published playback URLs. It does not send
large original files through Vercel.

The browser transfer code is vendored so this site can build from a standalone
checkout. When adopting an SDK change, copy `video/client/upload.ts` into
`src/lib/shared-video/upload.ts`, compare the files and rerun browser tests:

```sh
cmp ../dextery-infrastructure/video/client/upload.ts src/lib/shared-video/upload.ts
```

Each published post revision uses its own film references. Replacing or
unpublishing a post retires only that revision's references. If the film service
is unavailable during release, reconciliation retries on the blog list or via a
same-origin, authenticated `POST /api/admin/publishing/reconcile`. Check for
pending release work after an outage; do not delete originals to withdraw a post.

## Local and rollout checks

Use `npm run check`, `npm test`, `npm run test:e2e` and `CMS_ENABLED=false npm run build`.
The browser fixtures stay on loopback; isolated database tests run the actual
migrations. For development with a local S3-compatible emulator, set
`ANYA_PUBLISHING_LOCAL_S3_ENDPOINT=http://127.0.0.1:<port>` and dummy credentials.
This option is rejected in production.

**2026-12-07 local acceptance:** Chrome uploaded a 60,458,814-byte film with
sound. After interruption and reload, reselecting the original uploaded only the
missing second part. The stored original matched the source checksum. Using
PostgreSQL 17, PostgREST, an S3 emulator, and separate API and FFmpeg processes,
the film played with audio at a 390 × 844 viewport. Saving edits kept the previous
snapshot live, republishing kept the post URL, and withdrawal removed public
access. A separate browser run created, saved, reopened, published and withdrew
a two-block post. These were loopback checks, not a production or physical-device
trial.

For an approved rollout:

1. Back up and verify the Anya database, apply only the work-publishing migration
   after the existing CMS migration, and check editor/outsider/anonymous access.
2. Provision the project-scoped video integration using the infrastructure
   runbook. Configure multipart CORS for the actual site origin. Keep the video
   service's private bucket off the public Worker.
3. In an isolated preview, upload a PDF, image and film with sound. Interrupt
   the film transfer and resume it. Verify private draft denial, preview playback,
   category ordering, publish/update and unpublish, including direct media URLs.
4. Enable the publishing flag and deploy only with owner approval. Keep the
   paragraph CMS active throughout. Disabling the publishing flag hides work and
   download routes; it does **not** revoke existing film grants. Withdraw those
   publications and reconcile before disabling the flag if withdrawal is needed.
