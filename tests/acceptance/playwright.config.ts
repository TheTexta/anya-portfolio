import { defineConfig } from "@playwright/test";
import regular from "../../playwright.config";
import { backend, origin, visualChromiumArgs } from "./ports";

const servers = Array.isArray(regular.webServer) ? regular.webServer : [];
const [fixtureServer, siteServer] = servers;
if (servers.length !== 2 || !fixtureServer || !siteServer) {
  throw new Error("Acceptance needs the regular Playwright fixture and Astro servers.");
}
const webServer = servers.map(server => ({
  ...server,
  cwd: "../..",
  url: server === fixtureServer ? `${backend}/health` : `${origin}/admin`,
  command: server === fixtureServer ? server.command
    : `${server.command.replace("--port 4322", "--port 4428")} --config tests/acceptance/astro.config.mjs`,
  env: {
    ...server.env,
    ANYA_E2E_BACKEND_PORT: new URL(backend).port,
    ...(server === siteServer && {
      SITE_URL: origin,
      SUPABASE_URL: backend,
      ANYA_PUBLISHING_LOCAL_S3_ENDPOINT: backend,
      ASTRO_TELEMETRY_DISABLED: "1",
    }),
  },
}));

const browserSpecs = /(?:journeys|layout|accessibility)\.spec\.ts/;
const results = "../../test-results/acceptance";
export default defineConfig({
  ...regular,
  testDir: ".",
  snapshotPathTemplate: "approved/{platform}/{projectName}/{arg}{ext}",
  updateSnapshots: "none",
  timeout: 60_000,
  retries: 0,
  use: {
    ...regular.use,
    baseURL: origin,
    channel: undefined,
    reducedMotion: "reduce",
    colorScheme: "light",
    locale: "en-US",
    timezoneId: "UTC",
    deviceScaleFactor: 1,
  },
  projects: [
    { name: "chromium", testMatch: browserSpecs, outputDir: `${results}/chromium`, use: { browserName: "chromium" } },
    { name: "webkit", testMatch: browserSpecs, grepInvert: /@chromium-only/, outputDir: `${results}/webkit`, use: { browserName: "webkit" } },
    {
      // Repeated axe analysis crashes Playwright Firefox on these fixtures.
      // The Chromium and WebKit audits still execute every configured WCAG rule.
      name: "firefox", testMatch: /(?:journeys|layout)\.spec\.ts/, outputDir: `${results}/firefox`,
      use: { browserName: "firefox", launchOptions: { firefoxUserPrefs: { "accessibility.tabfocus": 7 } } },
    },
    {
      name: "visual", testMatch: "visual.spec.ts",
      use: { browserName: "chromium", launchOptions: { args: visualChromiumArgs } },
      outputDir: `${results}/visual-${process.env.ANYA_VISUAL_MODE === "candidate" ? "candidate" : "compare"}`,
    },
    { name: "diagnostics", testMatch: "diagnostics.spec.ts", outputDir: `${results}/diagnostics`, use: { browserName: "chromium",
      launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
    } },
  ],
  webServer,
});
