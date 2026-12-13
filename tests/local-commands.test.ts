import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { offlineBuildEnvironment, supportedNodeVersion } from "../scripts/local-environment.mjs";

test("local Node diagnostic matches the supported release range", () => {
  for (const version of ["22.23.4", "v22.23.4", "22.24.0", "22.99.99"]) assert.equal(supportedNodeVersion(version), true);
  for (const version of ["20.99.99", "22.23.3", "22.22.99", "23.0.0", "garbage"]) assert.equal(supportedNodeVersion(version), false);
});

test("offline build environment excludes inherited secrets and feature flags", () => {
  const safe = offlineBuildEnvironment({
    PATH: "/fixture/bin", TMPDIR: "/fixture/tmp",
    CMS_ENABLED: "true", ANYA_PUBLISHING_ENABLED: "true", ANYA_DEV_PUBLISHED_WORKS: "true",
    SUPABASE_URL: "https://production.invalid", SUPABASE_SERVICE_ROLE_KEY: "secret",
    PUBLIC_SECRET: "secret", R2_SECRET_ACCESS_KEY: "secret", NODE_OPTIONS: "--import=secret.mjs",
    VERCEL_TOKEN: "secret",
  });
  assert.equal(safe.CMS_ENABLED, "false");
  assert.equal(safe.ANYA_PUBLISHING_ENABLED, "false");
  assert.equal(safe.ANYA_DEV_PUBLISHED_WORKS, "false");
  assert.equal(safe.PATH, "/fixture/bin");
  assert.equal(safe.TMPDIR, "/fixture/tmp");
  assert.doesNotMatch(JSON.stringify(safe), /secret|production\.invalid|NODE_OPTIONS|VERCEL_TOKEN/);
});

test("offline build guard blocks fetch and TCP without making connections", () => {
  const result = spawnSync(process.execPath, [
    "--import", fileURLToPath(new URL("../scripts/offline-network.mjs", import.meta.url)),
    "--input-type=module", "--eval",
    `import assert from "node:assert/strict";
     import { Socket } from "node:net";
     import https from "node:https";
     await assert.rejects(fetch("https://production.invalid"), /forbids network/);
     assert.throws(() => new Socket().connect(443, "production.invalid"), /forbids network/);
     assert.throws(() => https.get("https://production.invalid"), /forbids network/);`,
  ], { env: offlineBuildEnvironment(process.env), encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
});

test("verify includes diagnostics, isolated integration tests and credential-free offline build; CI stays stronger", () => {
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(manifest.scripts.verify, "npm run check && npm test && npm run build:offline");
  const build = readFileSync(new URL("../scripts/build-offline.mjs", import.meta.url), "utf8");
  assert.match(build, /envDir: false/);
  assert.match(build, /offline-network\.mjs/);
  const ci = readFileSync(new URL("../.github/workflows/checks.yml", import.meta.url), "utf8");
  for (const command of ["npm ci", "npm run check", "npm test", "npm run build", "npm run test:e2e"]) assert.ok(ci.includes(command));
});
