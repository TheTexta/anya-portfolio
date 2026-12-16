import { defineConfig } from "@playwright/test";

// Intentionally independent of the regular suite's ports and backend state.
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  outputDir: "../../test-results/player",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:4338",
    channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure",
  },
  webServer: [
    { command: "node --import tsx tests/player/backend.ts", cwd: "../..", url: "http://127.0.0.1:54338/health", reuseExistingServer: false,
      gracefulShutdown: { signal: "SIGTERM", timeout: 5000 } },
    {
      command: "npm run dev -- --host 127.0.0.1 --port 4338 --ignore-lock",
      cwd: "../..", url: "http://127.0.0.1:4338/work/player-fixture", reuseExistingServer: false,
      env: {
        CMS_ENABLED: "true", ANYA_PUBLISHING_ENABLED: "true", SITE_URL: "http://127.0.0.1:4338",
        SUPABASE_URL: "http://127.0.0.1:54338", SUPABASE_ANON_KEY: "local-test-anon",
        SUPABASE_SERVICE_ROLE_KEY: "local-test-service", R2_ACCOUNT_ID: "local-test",
        R2_ACCESS_KEY_ID: "local-test", R2_SECRET_ACCESS_KEY: "local-test",
        R2_STAGING_BUCKET: "local-test-private", R2_PUBLISHED_BUCKET: "local-test-published",
        R2_PUBLIC_BASE_URL: "https://images.example.test/anya",
      },
    },
  ],
});
