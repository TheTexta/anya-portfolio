import type { APIRoute } from "astro";
import { invalidatePublicPortfolioCopy, requireEditor, serviceClient } from "../../../lib/cms/backend.server";
import { env } from "../../../lib/cms/config.server";
import { contactLinkErrors, defaultContact, missingContactLinks } from "../../../lib/cms/contact";
import { parseDocument, uploadedImageIds } from "../../../lib/cms/content";
import { assertSameOrigin, errorResponse, HttpError, json, readJson } from "../../../lib/cms/http.server";
import { publishingEnabled, requirePublishing } from "../../../lib/publishing/config.server";
import { rpc } from "../../../lib/publishing/database.server";

const unavailableProject = "A selected project is no longer published. Choose another or clear its slot.";

export const POST: APIRoute = async ({ request, cookies }) => {
  try {
    assertSameOrigin(request, env("SITE_URL"));
    const { client } = await requireEditor(cookies, request);
    const input = await readJson(request);
    const document = parseDocument(input.document);
    if (!Number.isSafeInteger(input.revision) || (input.revision as number) < 0) throw new HttpError(400, "Reload the paragraph before publishing.");
    const { data: current, error: readError } = await client.from("anya_portfolio_content").select("revision, document").eq("id", true).single();
    if (readError) throw new HttpError(503, "The paragraph could not be read. Try again.");
    if (current?.revision !== input.revision) throw new HttpError(409, "The homepage changed in another tab. Copy your edits, then reload before publishing.");
    // Older editors submit only the paragraph. Clearing the selection is explicit.
    const { caseStudies: previous, contact, contactStills } = parseDocument(current.document);
    if (!document.contact && contact) document.contact = contact;
    if (!document.contactStills && contactStills) document.contactStills = contactStills;
    if (!document.caseStudies && previous) document.caseStudies = previous;
    const hasResume = publishingEnabled() && await rpc<boolean>(client, "anya_work_has_resume") === true;
    const missingLinks = missingContactLinks((document.contact ?? defaultContact).message, hasResume);
    if (missingLinks.length) throw new HttpError(400, missingLinks.map(word => contactLinkErrors[word]).join(" "));
    if (document.caseStudies && JSON.stringify(document.caseStudies) !== JSON.stringify(previous)) {
      requirePublishing();
      const added = document.caseStudies.flatMap(({ slug }) =>
        slug && !previous?.some(slot => slot.slug === slug) ? [slug] : []);
      if (added.length) {
        const { data, error } = await client.from("anya_work_published_posts").select("slug").in("slug", added);
        if (error) throw new HttpError(503, "Could not check published projects. Try again.");
        if (!added.every(slug => data?.some(post => post.slug === slug))) {
          throw new HttpError(400, unavailableProject);
        }
      }
    }
    const images = uploadedImageIds(document);
    if (images.length) {
      const { data, error } = await serviceClient().from("anya_portfolio_assets").select("id, status").in("id",images);
      if (error || images.some(id => !data.some(asset => asset.id === id && asset.status === "published")))
        throw new HttpError(409, "Reload Homepage. New biography images and Contact stills are retired.");
    }
    invalidatePublicPortfolioCopy();
    const { data, error } = await client.rpc("anya_publish_portfolio", { p_document: document, p_revision: input.revision });
    if (error?.code === "23503") throw new HttpError(400, unavailableProject);
    if (error?.code === "23514") throw new HttpError(409, "Check the email, LinkedIn and résumé links in Contact before publishing again.");
    if (error?.code === "40001") throw new HttpError(409, "Copy your edits, then reopen Homepage to review changes before publishing.");
    if (error) throw new HttpError(503, "The homepage could not be published. Your changes are still in this editor. Try again.");
    invalidatePublicPortfolioCopy();
    return json(data);
  } catch (error) { return errorResponse(error); }
};
