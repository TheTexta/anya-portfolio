import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import vercel from "@astrojs/vercel";

export default defineConfig({
  output: "server",
  adapter: vercel(),
  vite: {
    // Worktrees may share installed dependencies; keep all generated cache local.
    cacheDir: process.env.ANYA_E2E === "true" ? ".astro/e2e-vite" : ".astro/vite",
    plugins: [tailwindcss()],
  },
});
