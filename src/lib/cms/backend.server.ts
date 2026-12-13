import { createServerClient, parseCookieHeader } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import type { AstroCookies } from "astro";
import { backendConfig, cmsEnabled, env } from "./config.server";
import { parseDocument, type PortfolioRecord } from "./content";
import { defaultDocument } from "./default-content";
import { defaultContact } from "./contact";
import { HttpError } from "./http.server";
import { verifyEditor } from "./access.server";
import { createPublicCopyLoader, PortfolioOutage } from "./public-copy.server";

export function sessionClient(cookies: AstroCookies, request: Request) {
  const { url, key } = backendConfig();
  // Supabase can read cookies again after signing in during this same request
  // (for example when an unapproved account must immediately be signed out).
  const jar = new Map(parseCookieHeader(request.headers.get("cookie") || "")
    .map(({ name, value }) => [name, value || ""]));
  return createServerClient(url, key, {
    cookieOptions: { path: "/", sameSite: "lax", httpOnly: true, secure: import.meta.env.PROD },
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (values) => values.forEach(({ name, value, options }) => {
        jar.set(name, value);
        cookies.set(name, value, options);
      }),
    },
  });
}

export function serviceClient() {
  const { url } = backendConfig();
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) throw new HttpError(503, "Image uploads are not configured yet.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function requireEditor(cookies: AstroCookies, request: Request) {
  const client = sessionClient(cookies, request);
  const user = await verifyEditor(client);
  return { client, user };
}

export async function loadPortfolio(): Promise<PortfolioRecord> {
  if (!cmsEnabled()) return { document: structuredClone({ ...defaultDocument, contact: defaultContact }), revision: 0, updated_at: null };
  const { url, key } = backendConfig();
  // No session cookies here: the public response is identical for every visitor.
  let transportFailed = false;
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        transportFailed = false;
        try {
          const response = await fetch(input, init);
          if (!response.ok || !response.body) return response;
          // Include a dropped body in transport failures. JSON parsing stays
          // with the SDK, so malformed or denied content cannot use old copy.
          return new Response(await response.arrayBuffer(), response);
        }
        catch (error) { transportFailed = true; throw error; }
      },
    },
  });
  const { data, error, status } = await client.from("anya_portfolio_content")
    .select("document, revision, updated_at").eq("id", true).single();
  // The SDK also reports invalid response JSON as status 0; that is not an outage.
  if (error && ((status === 0 && transportFailed) || status >= 500)) throw new PortfolioOutage();
  if (error || !data) throw new HttpError(503, "The portfolio is temporarily unavailable.");
  const document = parseDocument(data.document);
  document.contact ??= { ...defaultContact };
  return { document, revision: data.revision, updated_at: data.updated_at };
}

const publicCopy = createPublicCopyLoader(loadPortfolio);

// Admin reads continue to use loadPortfolio directly: never serve stale edits.
export async function loadPublicPortfolio(): Promise<PortfolioRecord> {
  if (!cmsEnabled()) {
    publicCopy.invalidate();
    return loadPortfolio();
  }
  try {
    const { url, key } = backendConfig();
    return await publicCopy.load(`${url}\0${key}`);
  } catch (error) {
    if (!(error instanceof PortfolioOutage)) publicCopy.invalidate();
    throw error;
  }
}

export const invalidatePublicPortfolioCopy = () => publicCopy.invalidate();
