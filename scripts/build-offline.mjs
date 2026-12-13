import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { offlineBuildEnvironment, supportedNodeVersion } from "./local-environment.mjs";

if (!supportedNodeVersion(process.versions.node)) {
  console.error("Offline build requires Node >=22.23.4 <23. Run npm run doctor.");
  process.exitCode = 1;
} else {
  const result = spawnSync(process.execPath, [
    "--import", fileURLToPath(new URL("./offline-network.mjs", import.meta.url)),
    "--input-type=module", "--eval",
    "const { build } = await import('astro'); await build({ vite: { envDir: false } });",
  ], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    env: offlineBuildEnvironment(process.env),
    stdio: "inherit",
  });
  if (result.error) console.error("Offline build could not start:", result.error.message);
  process.exitCode = result.status ?? 1;
}
