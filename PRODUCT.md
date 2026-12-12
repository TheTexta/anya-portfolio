# Anya portfolio

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Astro, TypeScript, Tailwind CSS, and npm. The public index uses Motion for disclosures and the header underline. ProseMirror supports the biography editor; the blog uses browser-only BlockNote. Vercel server routes connect the CMS to Supabase Auth/Postgres, R2 and the shared video service.

## Product Purpose

A minimal personal portfolio introducing Anya Kasuri and linking directly to her media work and organisations.

## Capabilities and Constraints

- Preserve the supplied introductory paragraph as the initial content and CMS-disabled fallback. Approved site editors may subsequently edit it through `/admin`.
- Open with full-bleed marbling behind the navigation and biography. Native scrolling pulls the print back into the [portfolio Figma frame](https://www.figma.com/design/P5gauYoTKwX8KMVYytOVHu/Anyas-site?node-id=0-1) while the ink moves independently. Reduced motion starts in the frame.
- Link biography phrases directly to published work. Editors can choose a specific project or supply a custom URL. Keep unavailable projects as plain text.
- Dotted underlines identify biography links. Keyboard focus shows an outline. Hovering the text leaves the typography and artwork alone.
- The homepage defaults to D's per-load pearlescent marbling; C stays at `?variant=c` and A is a fixed backup at `?variant=a`. Unknown values, including retired B, resolve to D.
- The homepage name is a bold Inter H1 in a sticky, borderless header. The biography and inline links use upright Source Serif 4 in white. The shared admin workspace uses Red Hat Text and Display with system, light and dark themes.
- Homepage administration owns the rich biography, résumé PDF, and category names and order. The separate blog workspace owns the ordered text, images and films in posts. Publishing is explicit; site-specific editor access is required.
- The homepage and `/work/` pages share the header, Projects dropdown and full-screen mobile menu. Both menus list published posts by category. On project pages the name links home. Videos use the project-scoped integration with the shared video backend, and public readers do not load the authoring editor.
- Homepage editors can feature up to three published projects and label their categories. Studies stack in order on every screen. Each shows a fitted excerpt, a film or image when available and a bottom-right **Read more** link to the full project. The desktop Projects button shows the current study’s category as you scroll and still opens the project index. Desktop film previews have individual bottom-left playback controls.
- Contact leads to the closing section on every screen, with Email, LinkedIn and Resume links. The credit footer is desktop-only.
- Production database, account grants, and R2/shared-delivery configuration were activated with owner approval on 2026-11-09. Application deployment and acceptance evidence are tracked in `docs/admin-cms.md`.
- The public repository is `TheTexta/anya-portfolio`; the production Vercel origin is `https://anya-portfolio-liard.vercel.app`.

## Evidence on Hand

- Introductory copy and destinations: <https://linktr.ee/anyakasuri>.
- TVM: <https://www.tvmtelevision.com/>.
- Post-Credits: <https://www.tvmtelevision.com/post-credits>.
- McGill Wine Society: <https://www.instagram.com/mcgillwinesociety/>.
- Typeface: <https://rsms.me/inter/>.
