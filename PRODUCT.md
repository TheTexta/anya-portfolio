# Anya portfolio

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Astro, TypeScript, Tailwind CSS, and npm. The public index uses Motion for disclosures. ProseMirror supports the biography editor; the blog uses browser-only BlockNote. Vercel server routes connect the CMS to Supabase Auth/Postgres, R2 and the shared video service.

## Product Purpose

A minimal personal portfolio introducing Anya Kasuri and linking directly to her media work and organisations.

## Capabilities and Constraints

- Preserve the supplied introductory paragraph as the initial content and CMS-disabled fallback. Approved site editors may subsequently edit it through `/admin`.
- Centre the paragraph over the name on both axes, at 40% of the desktop viewport width; reduce gutters on smaller screens.
- Link relevant projects and organisations throughout the paragraph directly to their destinations from Anya’s Linktree, rather than adding on-page work sections. Keep references without a verified destination unlinked.
- Dotted underlines identify biography links. Custom hover and keyboard-focus previews have square corners, a 1px border, relevant imagery where available, and one concise sentence.
- The homepage defaults to D's per-load pearlescent marbling; C stays at `?variant=c` and A is a fixed backup at `?variant=a`. Unknown values, including retired B, resolve to D.
- The homepage name is an Instrument Serif Italic 400 H1 within the artwork. The biography, inline links and previews use upright Instrument Serif 400 in white above it; the admin editor keeps black Inter on white.
- Homepage administration owns the rich biography, résumé PDF, and category names and order. The separate blog workspace owns the ordered text, images and films in posts. Publishing is explicit; site-specific editor access is required.
- The left-hand project index lists published posts by category. Each has a stable reading page under `/work/`. Videos use the project-scoped integration with the shared video backend, and public readers do not load the authoring editor.
- Production database, account grants, and R2/shared-delivery configuration were activated with owner approval on 2026-11-09. Application deployment and acceptance evidence are tracked in `docs/admin-cms.md`.
- The public repository is `TheTexta/anya-portfolio`; the production Vercel origin is `https://anya-portfolio-liard.vercel.app`.

## Evidence on Hand

- Introductory copy and destinations: <https://linktr.ee/anyakasuri>.
- TVM: <https://www.tvmtelevision.com/>.
- Post-Credits: <https://www.tvmtelevision.com/post-credits>.
- McGill Wine Society: <https://www.instagram.com/mcgillwinesociety/>.
- Typeface: <https://rsms.me/inter/>.
