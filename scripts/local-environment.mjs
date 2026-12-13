/** @param {string} version */
export function supportedNodeVersion(version) {
  const [major, minor, patch] = version.replace(/^v/, "").split(".").map(Number);
  return major === 22 && (minor > 23 || (minor === 23 && patch >= 4));
}

/**
 * @param {Record<string, string | undefined>} source
 * @returns {Record<string, string>}
 */
export function offlineBuildEnvironment(source) {
  // Do not inherit credentials, NODE_OPTIONS/preloads or npm lifecycle variables.
  /** @type {Record<string, string>} */
  const environment = {};
  for (const name of ["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL", "TZ", "SystemRoot"]) {
    if (source[name] !== undefined) environment[name] = source[name];
  }
  return {
    ...environment,
    NODE_ENV: "production",
    ASTRO_TELEMETRY_DISABLED: "1",
    ASTRO_DISABLE_UPDATE_CHECK: "true",
    CMS_ENABLED: "false",
    ANYA_PUBLISHING_ENABLED: "false",
    ANYA_DEV_PUBLISHED_WORKS: "false",
  };
}
