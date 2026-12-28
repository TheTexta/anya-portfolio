import config from "../../astro.config.mjs";

export default {
  ...config,
  devToolbar: { enabled: false },
  vite: { ...config.vite, cacheDir: ".astro/acceptance-vite" },
};
