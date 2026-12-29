// @ts-check
import { readFileSync } from "node:fs";
import { defineConfig } from "astro/config";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

// The site's own origin, without a trailing slash. The host's build settings set it
// (for Cloudflare Pages, SITE_URL=https://www.example.com); the example origin keeps
// a fresh copy building with no settings and is replaced before the first publish.
const SITE_URL = (process.env.SITE_URL ?? "https://example.com").replace(/\/+$/, "");

export default defineConfig({
  site: SITE_URL,
  output: "static",
  build: { format: "directory" },
  // Sentry tags every report with the build that produced it. Scripts stay external so
  // the security policy's script-src 'self' can allow them without inline exceptions.
  vite: {
    define: { __APP_RELEASE__: JSON.stringify(`${pkg.name}@${pkg.version}`) },
    build: { assetsInlineLimit: 0 },
  },
});
