import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import astro from "eslint-plugin-astro";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([".astro/", ".impeccable/", ".vercel/", ".github/modernize/.runtime/", "dist/", "playwright-report/", "test-results/"]),
  js.configs.recommended,
  {
    files: ["*.mjs", "scripts/**/*.mjs", "verification/**/*.mjs", "tests/concurrency/**/*.mjs"],
    languageOptions: { globals: globals.nodeBuiltin },
  },
  {
    files: ["**/*.ts", "**/*.astro"],
    extends: [tseslint.configs.recommended],
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", ignoreRestSiblings: true }],
    },
  },
  ...astro.configs["flat/recommended"],
  {
    // Astro's diagnostics resolve names in TypeScript frontmatter and templates.
    files: ["**/*.astro"],
    rules: { "no-undef": "off" },
  },
  {
    // These parsers deliberately remove or reject ASCII control characters.
    files: [
      "src/lib/cms/content.ts",
      "src/lib/publishing/{content,library.server,video.server}.ts",
      "src/lib/video-quality.ts",
    ],
    rules: { "no-control-regex": "off" },
  },
  {
    files: ["src/lib/**/*.ts", "src/pages/api/**/*.ts", "src/middleware.ts"],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
    },
  },
);
