import { URL } from "node:url";

// Keep the SDK's HTTPS origin validation in the tests. Intercept only this
// synthetic hostname in the Astro process, and serve it from the local fixture.
const fetchOriginal = globalThis.fetch;
globalThis.fetch = (input, init) => {
  if (typeof input === "string" && input.startsWith("https://shared-media.example.test/")) {
    const { pathname, search } = new URL(input);
    return fetchOriginal(`http://127.0.0.1:54329${pathname}${search}`, init);
  }
  return fetchOriginal(input, init);
};
