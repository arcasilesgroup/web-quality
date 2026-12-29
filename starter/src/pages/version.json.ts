// Built into dist/version.json. It names the commit the site was built from, so the ready
// check can tell the live site apart from an older deploy: the deploy host sets
// GITHUB_SHA (CI) or CF_PAGES_COMMIT_SHA (Cloudflare Pages), and a local build reads git.
// A folder with no git history answers "dev" and claims no commit.
import { execFileSync } from "node:child_process";
import process from "node:process";
import type { APIRoute } from "astro";

function commit(): string {
  const fromHost = (process.env.GITHUB_SHA ?? process.env.CF_PAGES_COMMIT_SHA ?? "").trim();
  if (fromHost !== "") return fromHost;
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "dev";
  }
}

export const GET: APIRoute = () =>
  new Response(`${JSON.stringify({ commit: commit() }, null, 2)}\n`, {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
