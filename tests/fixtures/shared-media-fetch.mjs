import { URL } from "node:url";
import process from "node:process";

// Keep the SDK's HTTPS origin validation in the tests. Intercept only this
// synthetic hostname in the Astro process, and serve it from the local fixture.
const fetchOriginal = globalThis.fetch;
globalThis.fetch = (input, init) => {
  if (typeof input === "string" && input.startsWith("https://shared-media.example.test/")) {
    const { pathname, search } = new URL(input);
    const port = Number(process.env.ANYA_E2E_BACKEND_PORT ?? 54329);
    return fetchOriginal(`http://127.0.0.1:${port}${pathname}${search}`, init);
  }
  return fetchOriginal(input, init);
};
