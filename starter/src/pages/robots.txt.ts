// Built into dist/robots.txt; Cloudflare Pages answers a missing file with index.html and
// a 200, so the crawler rules must exist as a real text file.
import type { APIRoute } from "astro";
import { robotsTxt } from "../discovery/robots";

export const GET: APIRoute = () =>
  new Response(robotsTxt(), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
