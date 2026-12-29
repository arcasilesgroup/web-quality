// Built into dist/sitemap.xml. It lists every public page and carries the date the content
// last changed: the last commit that touched the pages, never the build date, which would
// claim every page changed on every deploy.
import { execFileSync } from "node:child_process";
import process from "node:process";
import type { APIRoute } from "astro";
import { COOKIES, PRIVACY_PATH, absolute } from "../data/site";

const STARTER_UPDATED = "2026-12-29";
const PUBLIC_PAGES = ["/", `${PRIVACY_PATH}/`, `${COOKIES.page}/`];

function contentUpdated(): string {
  try {
    const date = execFileSync("git", ["log", "-1", "--format=%cs", "--", "src", "public", "website-ready.json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : STARTER_UPDATED;
  } catch {
    return STARTER_UPDATED;
  }
}

export const GET: APIRoute = () => {
  const lastmod = contentUpdated();
  const urls = PUBLIC_PAGES.map((path) => `  <url><loc>${absolute(path)}</loc><lastmod>${lastmod}</lastmod></url>`).join("\n");
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
  return new Response(body, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
};
