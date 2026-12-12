import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import vercel from "@astrojs/vercel";

export default defineConfig({
  output: "server",
  adapter: vercel(),
  vite: {
    // Browser fixtures may share installed dependencies with an isolated worktree.
    // Keep their optimized modules out of another checkout's node_modules cache.
    cacheDir: process.env.ANYA_E2E === "true" ? ".astro/e2e-vite" : undefined,
    plugins: [tailwindcss()],
  },
});
