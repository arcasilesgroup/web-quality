// The ready check on a small local site: every point answered, every taken-away part
// caught, and the statement that the search and AI-answer rules are the probe's own.

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PROBE_SOURCE, type ReadyReport, checkReady, renderReadyText, todayIso } from "../src/ready.ts";
import { runReady } from "../src/ready-cli.ts";
import { POINTS, type ReadyProfile, readProfile } from "../src/ready-profile.ts";

type Json = Record<string, unknown>;

const SECURITY_HEADERS: Record<string, string> = {
  "strict-transport-security": "max-age=63072000; includeSubDomains",
  "content-security-policy": "default-src 'self'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "geolocation=()",
};

interface SiteOptions {
  readonly omitHeader?: string;
  readonly sitemap?: boolean;
  readonly sitemapOmits?: string;
  readonly soft404?: boolean;
  readonly version?: boolean;
  readonly privacyLink?: boolean;
  readonly description?: boolean;
  readonly pageDeclaresSentry?: boolean;
  readonly liveVersion?: string;
  readonly profileEdit?: (profile: Json) => void;
}

interface Fixture {
  readonly url: string;
  readonly origin: string;
  readonly repo: string;
  readonly profilePath: string;
  readonly mainSha: string;
  readonly requests: { readonly method: string; readonly path: string }[];
  stop: () => Promise<void>;
}

const fixtures: Fixture[] = [];

afterEach(async () => {
  for (const fixture of fixtures.splice(0)) await fixture.stop();
});

function git(cwd: string, args: readonly string[]): string {
  const result = spawnSync("git", [...args], { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return (result.stdout ?? "").trim();
}

function baseProfile(): Json {
  const today = todayIso();
  return {
    site: "Example",
    owner: "Example SL",
    providers: {
      errors: { name: "Sentry", region: "eu" },
      watched: { name: "Sentry uptime" },
    },
    notNeeded: {
      logs: "no server runs",
      visits: "keeps no data",
      agents: "the site only has pages",
      cookies: "keeps nothing optional",
      backup: "keeps no data",
    },
    proofs: {
      errors: today,
      watched: today,
      accessibility: today,
      checks: today,
    },
    privacy: "/privacy",
    version: { url: "/health.json", field: "commit" },
    steps: { file: "RUNBOOK.md" },
  };
}

const RUNBOOK = `# Runbook

## Publish
Push and deploy.

## Go back
Redeploy the older version.

## Repair
Watch the errors and fix them.

## Who is told
The site owner.
`;

function homeHtml(options: SiteOptions): string {
  const description = options.description === false ? "" : '<meta name="description" content="Example previews Markdown and code on macOS.">';
  const links = options.privacyLink === false ? '<a href="/about">About</a>' : '<a href="/about">About</a> <a href="/privacy">Privacy</a>';
  const sentry = options.pageDeclaresSentry === false ? "" : '<script src="https://js.sentry-cdn.com/example.min.js"></script>';
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": "{origin}/#org", name: "Example", url: "{origin}", sameAs: ["https://github.com/example"] },
      { "@type": "WebSite", name: "Example", url: "{origin}", publisher: { "@id": "{origin}/#org" } },
    ],
  };
  return `<!doctype html>
<html lang="en"><head>
<title>Example — previews for every file</title>
${description}
<link rel="canonical" href="{origin}/">
<meta property="og:title" content="Example">
<meta property="og:description" content="Previews for every file">
<meta property="og:image" content="{origin}/share.png">
<script type="application/ld+json">${JSON.stringify(graph)}</script>
</head><body>
<main>
<h1>Example</h1>
<p>Example previews Markdown and code files on macOS in one quick look. It answers one question in one sentence for every visitor.</p>
<nav>${links}</nav>
</main>
${sentry}
</body></html>`;
}

function pageLinks(options: SiteOptions): string {
  return options.privacyLink === false ? '<a href="/about">About</a>' : '<a href="/about">About</a> <a href="/privacy">Privacy</a>';
}

function robotsTxt(): string {
  return `User-agent: *
Allow: /
Content-Signal: search=yes, ai-input=yes, ai-train=no

Sitemap: {origin}/sitemap.xml
`;
}

function sitemapXml(omitted?: string): string {
  const urls = ["/", "/about", "/privacy"]
    .filter((path) => path !== omitted)
    .map((path) => `<url><loc>{origin}${path}</loc><lastmod>2026-12-01</lastmod></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

async function startSite(options: SiteOptions = {}): Promise<Fixture> {
  const repo = mkdtempSync(join(tmpdir(), "web-quality-ready-"));
  const profile = baseProfile();
  options.profileEdit?.(profile);
  const profilePath = join(repo, "website-ready.json");
  writeFileSync(profilePath, `${JSON.stringify(profile, null, 2)}\n`);
  writeFileSync(join(repo, "RUNBOOK.md"), RUNBOOK);
  git(repo, ["init", "-q"]);
  git(repo, ["checkout", "-q", "-b", "main"]);
  git(repo, ["add", "-A"]);
  git(repo, ["-c", "user.name=Ready Test", "-c", "user.email=ready@example.invalid", "commit", "-q", "-m", "init"]);
  const mainSha = git(repo, ["rev-parse", "main"]);

  const requests: { method: string; path: string }[] = [];
  const headersFor = (type: string): Record<string, string> => {
    const headers: Record<string, string> = { ...SECURITY_HEADERS, "content-type": type };
    if (options.omitHeader !== undefined) delete headers[options.omitHeader];
    return headers;
  };

  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      requests.push({ method: request.method, path: url.pathname });
      const fill = (body: string): string => body.replaceAll("{origin}", url.origin);
      if (url.pathname === "/robots.txt") return new Response(fill(robotsTxt()), { headers: headersFor("text/plain") });
      if (url.pathname === "/sitemap.xml") {
        if (options.sitemap === false) return new Response("not found\n", { status: 404, headers: headersFor("text/plain") });
        return new Response(fill(sitemapXml(options.sitemapOmits)), { headers: headersFor("application/xml") });
      }
      if (url.pathname === "/llms.txt") {
        const llms = `# Example\n\n> Example previews Markdown and code on macOS.\n\n## Docs\n\n- [Home]({origin}/)\n`;
        return new Response(fill(llms), { headers: headersFor("text/plain; charset=utf-8") });
      }
      if (url.pathname === "/health.json") {
        if (options.version === false) return new Response("not found\n", { status: 404, headers: headersFor("text/plain") });
        const commit = options.liveVersion ?? mainSha;
        return new Response(`${JSON.stringify({ commit }, null, 2)}\n`, { headers: headersFor("application/json") });
      }
      if (url.pathname === "/") return new Response(fill(homeHtml(options)), { headers: headersFor("text/html; charset=utf-8") });
      if (url.pathname === "/about") {
        const about = `<!doctype html><html lang="en"><head><title>About Example</title></head><body><main><h1>About Example</h1><p>Example is a small project built for this check.</p><nav>${pageLinks(options)}</nav></main></body></html>`;
        return new Response(fill(about), { headers: headersFor("text/html; charset=utf-8") });
      }
      if (url.pathname === "/privacy") {
        const privacy = `<!doctype html><html lang="en"><head><title>Privacy</title></head><body><main><h1>Privacy</h1><p>Example (Example SL) uses Sentry to report errors on this website. Kept for 30 days.</p><nav>${pageLinks(options)}</nav></main></body></html>`;
        return new Response(fill(privacy), { headers: headersFor("text/html; charset=utf-8") });
      }
      if (options.soft404 === true) return new Response(fill(homeHtml(options)), { headers: headersFor("text/html; charset=utf-8") });
      return new Response("not found\n", { status: 404, headers: headersFor("text/plain") });
    },
  });

  const url = server.url.href;
  const fixture: Fixture = {
    url,
    origin: new URL(url).origin,
    repo,
    profilePath,
    mainSha,
    requests,
    stop: async () => {
      await server.stop(true);
      rmSync(repo, { recursive: true, force: true });
    },
  };
  fixtures.push(fixture);
  return fixture;
}

async function ready(fixture: Fixture, extra: readonly string[] = []): Promise<{ code: number; stdout: string }> {
  let stdout = "";
  const code = await runReady(
    [fixture.url, "--profile", fixture.profilePath, "--repo", fixture.repo, "--json", ...extra],
    { out: (text) => (stdout += text) },
  );
  return { code, stdout };
}

function reportOf(result: { stdout: string }): ReadyReport {
  return JSON.parse(result.stdout) as ReadyReport;
}

function statusOf(report: ReadyReport, id: string): { status: string; why: string } {
  const point = report.points.find((item) => item.id === id);
  if (point === undefined) throw new Error(`no point ${id} in the report`);
  return { status: point.status, why: point.why };
}

describe("a fully prepared site", () => {
  test("answers all 15 points and exits 0, reading only with GET", async () => {
    const fixture = await startSite();
    const result = await ready(fixture);
    expect(result.code).toBe(0);
    const report = reportOf(result);
    expect(report.schema).toBe(1);
    expect(report.target).toBe(`${fixture.origin}/`);
    expect(report.ready).toBe(true);
    expect(report.points.map((point) => point.id)).toEqual(POINTS.map((point) => point.id));
    expect(Object.fromEntries(report.points.map((point) => [point.id, point.status]))).toEqual({
      errors: "works",
      logs: "not-needed",
      watched: "works",
      visits: "not-needed",
      search: "works",
      aiAnswers: "works",
      agents: "not-needed",
      headers: "works",
      accessibility: "works",
      privacy: "works",
      cookies: "not-needed",
      backup: "not-needed",
      version: "works",
      checks: "works",
      steps: "works",
    });
    expect(report.summary).toEqual({ points: 15, works: 10, notNeeded: 5, off: 0, missing: 0, notProven: 0 });
    expect(fixture.requests.length).toBeGreaterThan(0);
    expect(fixture.requests.every((request) => request.method === "GET")).toBe(true);
  });

  test("prints compact axi rows with totals, next calls and how the probe rules stay the same", async () => {
    const fixture = await startSite();
    let stdout = "";
    const code = await runReady([fixture.url, "--profile", fixture.profilePath, "--repo", fixture.repo], {
      out: (text) => (stdout += text),
    });
    expect(code).toBe(0);
    expect(stdout).toContain(`target: ${fixture.origin}/\n`);
    expect(stdout).toContain("ready: true\n");
    expect(stdout).toContain("readiness: 10/15 points work, 5 not needed, 0 off, 0 missing, 0 not proven\n");
    expect(stdout).toContain("points[15]{id,status,why}:\n");
    expect(stdout).toContain("  errors,works,");
    expect(stdout).toContain("help[3]:\n");
    expect(stdout).toContain("rules: same as the ai-geo-seo probe: unchanged copy of skills/ai-geo-seo/scripts/probe.mjs");
  });

  test("the real command routes ready through web-quality", async () => {
    const fixture = await startSite();
    const child = Bun.spawn(
      [process.execPath, resolve(import.meta.dir, "..", "src", "cli.ts"), "ready", fixture.url, "--profile", fixture.profilePath, "--repo", fixture.repo, "--json"],
      { stdout: "pipe", stderr: "pipe" },
    );
    const [status, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()]);
    expect(status).toBe(0);
    const report = JSON.parse(stdout) as ReadyReport;
    expect(report.ready).toBe(true);
    expect(report.points).toHaveLength(15);
  });
});

describe("each part taken away fails a needed point", () => {
  const breakages: readonly { readonly name: string; readonly options: SiteOptions; readonly point: string; readonly expected: string }[] = [
    {
      name: "a security header is taken away",
      options: { omitHeader: "content-security-policy" },
      point: "headers",
      expected: "content-security-policy",
    },
    { name: "the sitemap is taken away", options: { sitemap: false }, point: "search", expected: "sitemap" },
    {
      name: "the sitemap leaves out a public page",
      options: { sitemapOmits: "/privacy" },
      point: "search",
      expected: "does not list /privacy",
    },
    { name: "the real 404 is taken away", options: { soft404: true }, point: "search", expected: "404" },
    { name: "the version file is taken away", options: { version: false }, point: "version", expected: "answers 404" },
    { name: "the privacy link is taken away", options: { privacyLink: false }, point: "privacy", expected: "no privacy link on /" },
  ];

  for (const breakage of breakages) {
    test(breakage.name, async () => {
      const fixture = await startSite(breakage.options);
      const result = await ready(fixture);
      expect(result.code).toBe(1);
      const report = reportOf(result);
      expect(report.ready).toBe(false);
      const point = statusOf(report, breakage.point);
      expect(point.status).toBe("missing");
      expect(point.why).toContain(breakage.expected);
      expect(report.summary.missing).toBeGreaterThanOrEqual(1);
    });
  }
});

describe("a profile claim without a dated proof is never works", () => {
  test("the errors provider without its proof date is missing", async () => {
    const fixture = await startSite({
      profileEdit: (profile) => {
        const proofs = profile["proofs"] as Record<string, string>;
        delete proofs["errors"];
      },
    });
    const result = await ready(fixture);
    expect(result.code).toBe(1);
    const point = statusOf(reportOf(result), "errors");
    expect(point.status).toBe("missing");
    expect(point.why).toContain("no dated proof");
  });

  test("a dated restore proof makes backup work", async () => {
    const fixture = await startSite({
      profileEdit: (profile) => {
        delete (profile["notNeeded"] as Record<string, string>)["backup"];
        (profile["proofs"] as Record<string, string>)["restore"] = todayIso();
      },
    });
    const result = await ready(fixture);
    expect(result.code).toBe(0);
    const point = statusOf(reportOf(result), "backup");
    expect(point.status).toBe("works");
    expect(point.why).toContain("restore was proven");
  });

  test("accessibility and checks without their proof dates are missing", async () => {
    const fixture = await startSite({
      profileEdit: (profile) => {
        const proofs = profile["proofs"] as Record<string, string>;
        delete proofs["accessibility"];
        delete proofs["checks"];
      },
    });
    const result = await ready(fixture);
    expect(result.code).toBe(1);
    const report = reportOf(result);
    expect(statusOf(report, "accessibility").status).toBe("missing");
    expect(statusOf(report, "checks").status).toBe("missing");
  });
});

describe("the cookie point reads the profile's cookie declaration", () => {
  test("without a cookies section and without notNeeded.cookies it is missing, not not-proven", async () => {
    const fixture = await startSite({
      profileEdit: (profile) => {
        delete (profile["notNeeded"] as Record<string, string>)["cookies"];
      },
    });
    const result = await ready(fixture);
    expect(result.code).toBe(1);
    const report = reportOf(result);
    const point = statusOf(report, "cookies");
    expect(point.status).toBe("missing");
    expect(point.why).toContain("cookies section");
    expect(report.summary.notProven).toBe(0);
  });

  test("a cookies section contradicted by notNeeded.cookies is refused when it declares a purpose", async () => {
    const fixture = await startSite({
      profileEdit: (profile) => {
        profile["cookies"] = {
          page: "/cookies",
          purposes: [{ id: "analytics", name: "Analytics", hosts: [], storage: [] }],
        };
      },
    });
    const result = await ready(fixture);
    expect(result.code).toBe(2);
    expect(result.stdout).toContain("notNeeded.cookies contradicts cookies.purposes");
  });

  test("an unknown cookie key or a 24-month choice is refused by field name", () => {
    const directory = mkdtempSync(join(tmpdir(), "web-quality-cookie-profile-"));
    const file = join(directory, "website-ready.json");
    try {
      writeFileSync(file, JSON.stringify({ cookies: { page: "/cookies", extra: true } }));
      expect(() => readProfile(file)).toThrow('cookies has an unknown key "extra"');
      writeFileSync(file, JSON.stringify({ cookies: { page: "/cookies", choice: { name: "c", months: 24 } } }));
      expect(() => readProfile(file)).toThrow("12 months");
      writeFileSync(
        file,
        JSON.stringify({
          cookies: {
            page: "/cookies",
            embeds: [{ id: "map", provider: "Maps", kind: "map", title: "Map", src: "https://maps.example/embed" }],
          },
        }),
      );
      expect(readProfile(file).cookies?.embeds[0]?.hosts).toEqual(["https://maps.example"]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("the ai-geo-seo probe rules are reused, unchanged and pinned", () => {
  test("the vendored probe is the pinned file byte for byte, and the report names it", async () => {
    const vendored = readFileSync(resolve(import.meta.dir, "..", "src", "geo-seo", "probe.mjs"));
    const sha256 = createHash("sha256").update(vendored).digest("hex");
    expect(sha256).toBe(PROBE_SOURCE.sha256);
    const fixture = await startSite();
    const result = await ready(fixture);
    const report = reportOf(result);
    expect(report.rules).toEqual({
      source: `${PROBE_SOURCE.repository} ${PROBE_SOURCE.path}`,
      commit: PROBE_SOURCE.commit,
      sha256: PROBE_SOURCE.sha256,
      unchanged: true,
    });
  });

  test("a missing meta description is the probe's finding", async () => {
    const fixture = await startSite({ description: false });
    const result = await ready(fixture);
    expect(result.code).toBe(1);
    const point = statusOf(reportOf(result), "search");
    expect(point.status).toBe("missing");
    expect(point.why).toContain("the page has no meta description");
  });
});

describe("built but not published, and the command line", () => {
  test("a provider declared in the profile but not on the page is off", async () => {
    const fixture = await startSite({ pageDeclaresSentry: false });
    const result = await ready(fixture);
    expect(result.code).toBe(1);
    const point = statusOf(reportOf(result), "errors");
    expect(point.status).toBe("off");
    expect(point.why).toContain("not declare");
  });

  test("a live version behind main is off", async () => {
    const fixture = await startSite({ liveVersion: "1111111" });
    const result = await ready(fixture);
    expect(result.code).toBe(1);
    const point = statusOf(reportOf(result), "version");
    expect(point.status).toBe("off");
    expect(point.why).toContain("is not main");
  });

  test("a missing profile is a usage error with the axi error shape", async () => {
    let stdout = "";
    const code = await runReady(["https://example.com", "--profile", "/nonexistent/website-ready.json"], {
      out: (text) => (stdout += text),
    });
    expect(code).toBe(2);
    expect(stdout).toContain("error: ");
    expect(stdout).toContain("code: PROFILE_MISSING");
    expect(stdout).toContain("help[1]:");
  });

  test("an unknown profile key is refused by name", async () => {
    const directory = mkdtempSync(join(tmpdir(), "web-quality-ready-profile-"));
    const file = join(directory, "website-ready.json");
    writeFileSync(file, JSON.stringify({ notNeeded: { headers: "not today" } }));
    try {
      let stdout = "";
      const code = await runReady(["https://example.com", "--profile", file], { out: (text) => (stdout += text) });
      expect(code).toBe(2);
      expect(stdout).toContain("code: INVALID_PROFILE");
      expect(stdout).toContain("field: notNeeded.headers");
      expect(stdout).toContain("never not needed");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("help prints the ready page and a JSON entry", async () => {
    let text = "";
    expect(await runReady(["--help"], { out: (chunk) => (text += chunk) })).toBe(0);
    expect(text).toContain("web-quality ready <address> [options]");
    expect(text).toContain("Exit codes");
    let json = "";
    expect(await runReady(["--help", "--json"], { out: (chunk) => (json += chunk) })).toBe(0);
    expect((JSON.parse(json) as { command: { name: string; points: string[] } }).command).toMatchObject({
      name: "ready",
      points: POINTS.map((point) => point.id),
    });
  });

  test("reasoning shapes of the report stay readable without the CLI", async () => {
    const fixture = await startSite();
    const profile: ReadyProfile = readProfile(fixture.profilePath);
    const report = await checkReady({ address: fixture.url, profile, repoDir: fixture.repo });
    expect(report.ready).toBe(true);
    expect(renderReadyText(report, { quiet: true })).toContain("points: 0");
  });
});
