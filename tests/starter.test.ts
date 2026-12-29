// The starter folder is the one starting point for a new website, ours or a client's.
// These tests build it the way a new site does, serve the built folder with the starter's
// own Pages-like preview server, run the ready check on it, and prove the check fails when
// a needed piece is taken out. They also prove the starter carries no brand and no private
// name while its README says how to add the Arcasiles brand kit to our own sites.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { todayIso } from "../src/ready.ts";
import type { ReadyReport } from "../src/ready.ts";
import { runReady } from "../src/ready-cli.ts";

const ROOT = resolve(import.meta.dir, "..");
const STARTER = resolve(ROOT, "starter");
// The fixture installs the starter's own dependencies and builds it several times; it
// also removes the temporary copy, so no part of it runs on the 5-second default.
setDefaultTimeout(120_000);
const COPIES_SKIP = new Set(["node_modules", "dist", ".astro", ".git"]);
const DUMMY_DSN = "https://public@o123.ingest.de.sentry.io/456";
const DUMMY_POSTHOG_KEY = "phc_made_up_site_starter";
const TODAY = todayIso();

type Json = Record<string, unknown>;

interface SiteServer {
  readonly url: string;
  close(): Promise<void>;
}

type CreateSiteServer = (distRoot: string, port?: number) => Promise<SiteServer>;

interface Outcome {
  readonly code: number;
  readonly report: ReadyReport;
}

function copyTree(from: string, to: string): void {
  cpSync(from, to, {
    recursive: true,
    filter: (source: string) => !COPIES_SKIP.has(source.split(/[\\/]/).pop() ?? ""),
  });
}

function filesBelow(directory: string, skip: ReadonlySet<string> = COPIES_SKIP): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...filesBelow(path, skip));
    else if (entry.isFile()) found.push(path);
  }
  return found;
}

function git(cwd: string, args: readonly string[]): string {
  const result = spawnSync("git", [...args], { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return (result.stdout ?? "").trim();
}

function run(command: string, args: readonly string[], cwd: string, env: Record<string, string> = {}): void {
  const result = spawnSync(command, [...args], { cwd, encoding: "utf8", env: { ...process.env, ...env } });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed in ${cwd}:\n${result.stdout}\n${result.stderr}`);
  }
}

function freePort(): Promise<number> {
  return new Promise((resolvePort, rejectPort) => {
    const server = createServer();
    server.once("error", rejectPort);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        server.close();
        rejectPort(new Error("the port probe reported no port"));
        return;
      }
      const port = address.port;
      server.close(() => resolvePort(port));
    });
  });
}

let workspace: string;
let repo: string;
let mainSha: string;
let origin: string;
let originPort: number;
let launchedProfile: Json;
let launchedProfileText: string;
let configuredDist: string;
let offDist: string;
let createSiteServer: CreateSiteServer;

/** Builds the starter with Astro run by Bun, so the test does not depend on the Node the host has. */
function buildStarter(cwd: string, env: Record<string, string>, outDir?: string): string {
  const astroDir = join(cwd, "node_modules", "astro");
  const manifest = JSON.parse(readFileSync(join(astroDir, "package.json"), "utf8")) as { bin: { astro: string } };
  const bin = resolve(astroDir, manifest.bin.astro);
  const args = [bin, "build", ...(outDir === undefined ? [] : ["--outDir", outDir])];
  run(process.execPath, args, cwd, {
    SITE_URL: "",
    PUBLIC_SENTRY_DSN: "",
    PUBLIC_POSTHOG_KEY: "",
    GITHUB_SHA: "",
    CF_PAGES_COMMIT_SHA: "",
    ...env,
  });
  return outDir ?? join(cwd, "dist");
}

async function withOriginSite<T>(distRoot: string, fn: (url: string) => Promise<T>): Promise<T> {
  const server = await createSiteServer(distRoot, originPort);
  try {
    return await fn(server.url);
  } finally {
    await server.close();
  }
}

async function readyAtUrl(targetUrl: string, profilePath = join(repo, "website-ready.json"), repoDir = repo): Promise<Outcome> {
  let stdout = "";
  const code = await runReady([`${targetUrl}/`, "--profile", profilePath, "--repo", repoDir, "--json"], {
    out: (text) => (stdout += text),
  });
  return { code, report: JSON.parse(stdout) as ReadyReport };
}

async function readyAtOrigin(distRoot: string, profilePath = join(repo, "website-ready.json"), repoDir = repo): Promise<Outcome> {
  let outcome: Outcome | undefined;
  await withOriginSite(distRoot, async (url) => {
    outcome = await readyAtUrl(url, profilePath, repoDir);
  });
  if (outcome === undefined) throw new Error("the site server did not answer");
  return outcome;
}

function pointOf(report: ReadyReport, id: string): { status: string; why: string } {
  const point = report.points.find((item) => item.id === id);
  if (point === undefined) throw new Error(`no point ${id} in the report`);
  return { status: point.status, why: point.why };
}

function statuses(report: ReadyReport): Record<string, string> {
  return Object.fromEntries(report.points.map((point) => [point.id, point.status]));
}

function editFile(path: string, edit: (text: string) => string): void {
  const before = readFileSync(path, "utf8");
  const after = edit(before);
  if (after === before) throw new Error(`the test mutation changed nothing in ${path}`);
  writeFileSync(path, after);
}

beforeAll(async () => {
  workspace = mkdtempSync(join(tmpdir(), "web-quality-starter-"));
  repo = join(workspace, "site");
  copyTree(STARTER, repo);

  // A launched site records its proof dates; the shipped starter keeps proofs empty on purpose.
  const profile = JSON.parse(readFileSync(join(repo, "website-ready.json"), "utf8")) as Json;
  launchedProfile = profile;
  await expect(JSON.stringify(starterProofs())).toBe("{}");
  launchedProfileText = `${JSON.stringify(
    { ...profile, proofs: { errors: TODAY, watched: TODAY, visits: TODAY, accessibility: TODAY, checks: TODAY } },
    null,
    2,
  )}\n`;
  writeFileSync(join(repo, "website-ready.json"), launchedProfileText);

  git(repo, ["init", "-q"]);
  git(repo, ["checkout", "-q", "-b", "main"]);
  git(repo, ["add", "-A"]);
  git(repo, ["-c", "user.name=Starter Test", "-c", "user.email=starter@example.invalid", "commit", "-q", "-m", "init"]);
  mainSha = git(repo, ["rev-parse", "main"]);

  run(process.execPath, ["install", "--frozen-lockfile"], repo);

  originPort = await freePort();
  origin = `http://127.0.0.1:${originPort}`;

  // First the build a fresh copy makes with no provider settings: monitoring switched off.
  const builtOff = buildStarter(repo, { SITE_URL: origin });
  offDist = join(workspace, "off-dist");
  cpSync(builtOff, offDist, { recursive: true });

  configuredDist = buildStarter(repo, { SITE_URL: origin, PUBLIC_SENTRY_DSN: DUMMY_DSN, PUBLIC_POSTHOG_KEY: DUMMY_POSTHOG_KEY });

  const serveModule = (await import(pathToFileURL(join(repo, "scripts", "serve.mjs")).href)) as { createSiteServer: CreateSiteServer };
  createSiteServer = serveModule.createSiteServer;
}, 300_000);

afterAll(() => {
  if (workspace === undefined) return;
  // Dependencies are many small files; removing them before the rest keeps the cleanup quick.
  const modules = join(repo, "node_modules");
  if (existsSync(modules)) rmSync(modules, { recursive: true, force: true });
  rmSync(workspace, { recursive: true, force: true });
}, 120_000);

function starterProofs(): Json {
  const shipped = JSON.parse(readFileSync(join(STARTER, "website-ready.json"), "utf8")) as { proofs?: Json };
  return shipped.proofs ?? {};
}

describe("the starter carries no brand and no private name", () => {
  const brandOrPrivate = /arcasiles|soydachi|dachi|gogotchuri|inmabertomeuabogada|fintechconf|spacebar/i;
  const privateOnly = /soydachi|dachi|gogotchuri|inmabertomeuabogada|fintechconf|spacebar/i;

  test("its site files carry neither a brand nor a private name", () => {
    const offenders: string[] = [];
    for (const file of filesBelow(STARTER)) {
      const name = file.split(/[\\/]/).pop() ?? "";
      const text = readFileSync(file, "utf8");
      // The README and the runbook name the public tool and, in the README, the brand kit;
      // the pages, profile and config must stay free of both.
      const forbidden = name === "README.md" || name === "RUNBOOK.md" ? privateOnly : brandOrPrivate;
      if (forbidden.test(text)) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });

  test("the built site carries neither a brand nor a private name", () => {
    const offenders = filesBelow(configuredDist).filter((file) => brandOrPrivate.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  test("the README says how our own sites add the Arcasiles brand kit and its privacy notice component", () => {
    const readme = readFileSync(join(STARTER, "README.md"), "utf8");
    expect(readme).toContain("@arcasilesgroup/brand-kit");
    expect(readme).toContain("PrivacyNotice");
    expect(readme).toContain("@arcasilesgroup/brand-kit/astro/privacy-notice");
    expect(readme).toMatch(/client/i);
  });
});

describe("a starter with monitoring switched off reports its providers off", () => {
  test("the built page ships no monitoring script and the ready check says errors and visits are off", async () => {
    const home = readFileSync(join(offDist, "index.html"), "utf8");
    expect(home).not.toContain("monitoring-errors");
    expect(home).not.toContain("monitoring-visits");
    expect(home).not.toMatch(/<script[^>]+src=/);
    expect(home).not.toContain("Sentry");
    expect(home).not.toContain("PostHog");

    const { code, report } = await readyAtOrigin(offDist);
    expect(code).toBe(1);
    expect(report.ready).toBe(false);
    const collected = statuses(report);
    expect(collected.errors).toBe("off");
    expect(collected.visits).toBe("off");
    expect(pointOf(report, "errors").why).toContain("does not declare");
    expect(pointOf(report, "visits").why).toContain("does not declare");
    for (const point of ["search", "aiAnswers", "headers", "privacy", "version", "steps"]) {
      expect(collected[point]).toBe("works");
    }
  });
});

describe("the built starter passes the ready check", () => {
  test("all 15 points answer, 11 work, 4 are not needed, and the run exits 0", async () => {
    const { code, report } = await readyAtOrigin(configuredDist);
    expect(code).toBe(0);
    expect(report.ready).toBe(true);
    expect(statuses(report)).toEqual({
      errors: "works",
      logs: "not-needed",
      watched: "works",
      visits: "works",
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
    expect(report.summary).toEqual({ points: 15, works: 11, notNeeded: 4, off: 0, missing: 0, notProven: 0 });
  });

  test("the configured page declares both providers, links the privacy page and names main in its version file", async () => {
    const home = readFileSync(join(configuredDist, "index.html"), "utf8");
    expect(home).toMatch(/<meta name="monitoring-errors" content="Sentry \(EU\)">/);
    expect(home).toMatch(/<meta name="monitoring-visits" content="PostHog \(EU\), cookieless">/);
    expect(home).toMatch(/<script type="module" src="\/_astro\/[^"]+\.js"><\/script>/);
    expect(home).toContain('href="/privacy"');

    const version = JSON.parse(readFileSync(join(configuredDist, "version.json"), "utf8")) as { commit: string };
    expect(version.commit).toBe(mainSha);

    const privacy = readFileSync(join(configuredDist, "privacy", "index.html"), "utf8");
    expect(privacy).toContain("Example Site");
    expect(privacy).toContain("Example Owner");
    expect(privacy).toContain("Sentry");
    expect(privacy).toContain("PostHog");
    expect(privacy).toMatch(/30 days/);
    expect(privacy).toMatch(/12 months/);
  });

  test("the served site sends the security headers and a real 404 page", async () => {
    await withOriginSite(configuredDist, async (url) => {
      const home = await fetch(`${url}/`);
      for (const header of [
        "strict-transport-security",
        "content-security-policy",
        "x-content-type-options",
        "referrer-policy",
        "permissions-policy",
      ]) {
        expect(home.headers.get(header) ?? "").not.toBe("");
      }
      const missing = await fetch(`${url}/no-such-address`);
      expect(missing.status).toBe(404);
      expect(await missing.text()).toBe(readFileSync(join(configuredDist, "404.html"), "utf8"));
    });
  });

  test("the privacy page is fed from the profile file", async () => {
    const changed = { ...launchedProfile, site: "Clinic Example", owner: "Clinic Example SL" };
    const profilePath = join(repo, "website-ready.json");
    writeFileSync(profilePath, `${JSON.stringify(changed, null, 2)}\n`);
    try {
      const outDir = join(workspace, "privacy-fed-build");
      buildStarter(repo, { SITE_URL: origin }, outDir);
      const privacy = readFileSync(join(outDir, "privacy", "index.html"), "utf8");
      expect(privacy).toContain("Clinic Example");
      expect(privacy).toContain("Clinic Example SL");
      expect(privacy).not.toContain("Example Owner");
    } finally {
      writeFileSync(profilePath, launchedProfileText);
    }
  });

  test("the starter's own tests pass against the built site", () => {
    run("node", ["--test", "tests/site.test.mjs"], repo, {
      SITE_URL: origin,
      PUBLIC_SENTRY_DSN: DUMMY_DSN,
      PUBLIC_POSTHOG_KEY: DUMMY_POSTHOG_KEY,
    });
  });

  test("the monitoring setup keeps one visit in ten and scrubs secrets before sending", async () => {
    const config = (await import(pathToFileURL(join(repo, "src", "monitoring", "config.ts")).href)) as {
      hasMonitoringConfig(env: Record<string, string>): boolean;
      resolveMonitoringConfig(env: Record<string, string>, defaults: { environment: string; release: string }): {
        sentry?: { tracesSampleRate: number; environment: string; release: string };
        posthog?: { host: string };
      };
    };
    expect(config.hasMonitoringConfig({})).toBe(false);
    const resolved = config.resolveMonitoringConfig(
      { PUBLIC_SENTRY_DSN: ` ${DUMMY_DSN} `, PUBLIC_POSTHOG_KEY: ` ${DUMMY_POSTHOG_KEY} ` },
      { environment: "production", release: "site-starter@0.1.0" },
    );
    expect(resolved.sentry?.tracesSampleRate).toBe(0.1);
    expect(resolved.sentry?.release).toBe("site-starter@0.1.0");
    expect(resolved.posthog?.host).toBe("https://eu.i.posthog.com");

    const scrub = (await import(pathToFileURL(join(repo, "src", "monitoring", "scrub.ts")).href)) as {
      maskQueryString(value: string): string;
      scrubSentryEvent<T>(event: T): T;
      scrubPostHogPayload<T>(value: T): T;
    };
    expect(scrub.maskQueryString("https://example.com/?token=made-up-token&page=2")).toBe(
      "https://example.com/?token=[Filtered]&page=2",
    );
    const event = scrub.scrubSentryEvent({
      request: {
        url: "https://example.com/?password=made-up-password&page=2",
        data: { answer: "made-up-form-answer" },
        cookies: { session: "made-up-cookie" },
        headers: { Authorization: "Bearer made-up-auth" },
      },
      extra: { email: "made-up@example.com", route: "/" },
    });
    const eventJson = JSON.stringify(event);
    for (const secret of ["made-up-password", "made-up-form-answer", "made-up-cookie", "made-up-auth", "made-up@example.com"]) {
      expect(eventJson).not.toContain(secret);
    }
    expect(eventJson).toContain("page=2");
    const posthog = scrub.scrubPostHogPayload({
      api_key: "phc_made_up",
      batch: [{ event: "$pageview", properties: { token: "phc_made_up", distinct_id: "$posthog_cookieless", $current_url: "https://example.com/?token=made-up-token" } }],
    });
    expect(JSON.stringify(posthog)).not.toContain("made-up-token");
    expect(JSON.stringify(posthog)).toContain('"token":"phc_made_up"');
    expect(JSON.stringify(posthog)).toContain('"distinct_id":"$posthog_cookieless"');
  });
});

describe("a needed piece taken out fails the ready check", () => {
  const breakages: readonly {
    readonly name: string;
    readonly point: string;
    readonly expected: string;
    readonly status?: "missing" | "off";
    readonly mutate: (dist: string) => void;
  }[] = [
    {
      name: "a security header is taken out of _headers",
      point: "headers",
      expected: "content-security-policy",
      mutate: (dist) =>
        editFile(join(dist, "_headers"), (text) => text.replace(/^\s*Content-Security-Policy:.*\n/m, "")),
    },
    {
      name: "the sitemap is taken out",
      point: "search",
      expected: "sitemap",
      mutate: (dist) => rmSync(join(dist, "sitemap.xml")),
    },
    {
      name: "the sitemap leaves out the privacy page",
      point: "search",
      expected: "does not list /privacy",
      mutate: (dist) =>
        editFile(join(dist, "sitemap.xml"), (text) => text.replace(/\s*<url><loc>[^<]*\/privacy\/<\/loc>.*?<\/url>/, "")),
    },
    {
      name: "robots.txt is taken out",
      point: "search",
      expected: "robots.missing",
      mutate: (dist) => rmSync(join(dist, "robots.txt")),
    },
    {
      name: "the llms.txt map is taken out",
      point: "aiAnswers",
      expected: "llms.missing",
      mutate: (dist) => rmSync(join(dist, "llms.txt")),
    },
    {
      name: "robots.txt stops declaring Content-Signal",
      point: "aiAnswers",
      expected: "Content-Signal",
      mutate: (dist) => editFile(join(dist, "robots.txt"), (text) => text.replace(/^Content-Signal:.*\n/m, "")),
    },
    {
      name: "the structured data is taken out",
      point: "search",
      expected: "jsonld.missing",
      mutate: (dist) =>
        editFile(join(dist, "index.html"), (text) => text.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, "")),
    },
    {
      name: "the meta description is taken out",
      point: "search",
      expected: "meta description",
      mutate: (dist) => editFile(join(dist, "index.html"), (text) => text.replace(/<meta name="description"[^>]*>/, "")),
    },
    {
      name: "the main text is taken out so scripts would be needed",
      point: "aiAnswers",
      expected: "not readable without scripts",
      mutate: (dist) =>
        editFile(join(dist, "index.html"), (text) => text.replace(/<main>[\s\S]*?<\/main>/, "<main><h1>Example Site</h1></main>")),
    },
    {
      name: "the privacy link is taken out of the home page",
      point: "privacy",
      expected: "no privacy link on /",
      mutate: (dist) =>
        editFile(join(dist, "index.html"), (text) => text.replace(/<a[^>]*href="\/privacy"[^>]*>[^<]*<\/a>/g, "")),
    },
    {
      name: "the privacy text stops naming its owner",
      point: "privacy",
      expected: "does not name its owner",
      mutate: (dist) => editFile(join(dist, "privacy", "index.html"), (text) => text.replaceAll("Example Owner", "Nobody")),
    },
    {
      name: "the version file names an older commit",
      point: "version",
      expected: "is not main",
      status: "off",
      mutate: (dist) => writeFileSync(join(dist, "version.json"), `${JSON.stringify({ commit: "1111111" })}\n`),
    },
    {
      name: "the version file is taken out",
      point: "version",
      expected: "answers 404",
      mutate: (dist) => rmSync(join(dist, "version.json")),
    },
    {
      name: "the page stops declaring the error provider",
      point: "errors",
      expected: "does not declare",
      status: "off",
      mutate: (dist) => editFile(join(dist, "index.html"), (text) => text.replace(/\s*<meta name="monitoring-(?:errors|visits)"[^>]*>/g, "")),
    },
  ];

  breakages.forEach((breakage, index) => {
    test(breakage.name, async () => {
      const mutated = join(workspace, `break-${index}`);
      cpSync(configuredDist, mutated, { recursive: true });
      breakage.mutate(mutated);
      const { code, report } = await readyAtOrigin(mutated);
      expect(code).toBe(1);
      expect(report.ready).toBe(false);
      const point = pointOf(report, breakage.point);
      expect(point.status).toBe(breakage.status ?? "missing");
      expect(point.why).toContain(breakage.expected);
    });
  });

  test("a missing address answering the home page with 200 fails the search point", async () => {
    const home = readFileSync(join(configuredDist, "index.html"), "utf8");
    const inner = await createSiteServer(configuredDist, 0);
    const proxy = Bun.serve({
      port: originPort,
      hostname: "127.0.0.1",
      async fetch(request) {
        const url = new URL(request.url);
        const response = await fetch(`${inner.url}${url.pathname}${url.search}`);
        if (response.status !== 404) return response;
        const headers = new Headers(response.headers);
        headers.set("content-type", "text/html; charset=utf-8");
        headers.delete("content-length");
        return new Response(home, { status: 200, headers });
      },
    });
    try {
      const { code, report } = await readyAtUrl(`http://127.0.0.1:${originPort}`);
      expect(code).toBe(1);
      const point = pointOf(report, "search");
      expect(point.status).toBe("missing");
      expect(point.why).toContain("a missing address answers 200, not 404");
    } finally {
      proxy.stop(true);
      await inner.close();
    }
  });

  test("a proof date removed from the profile is never reported as works", async () => {
    const profile = JSON.parse(launchedProfileText) as Json;
    delete (profile["proofs"] as Json)["visits"];
    const profilePath = join(workspace, "profile-no-visit-proof.json");
    writeFileSync(profilePath, `${JSON.stringify(profile, null, 2)}\n`);
    const { code, report } = await readyAtOrigin(configuredDist, profilePath);
    expect(code).toBe(1);
    const point = pointOf(report, "visits");
    expect(point.status).toBe("missing");
    expect(point.why).toContain("no dated proof");
  });

  test("a heading removed from the written runbook fails the steps point", async () => {
    const runbookPath = join(repo, "RUNBOOK-broken.md");
    const broken = readFileSync(join(repo, "RUNBOOK.md"), "utf8").replace(/^## Repair$/m, "## Fix");
    writeFileSync(runbookPath, broken);
    const profilePath = join(workspace, "profile-broken-steps.json");
    writeFileSync(profilePath, `${JSON.stringify({ ...launchedProfile, steps: { file: "RUNBOOK-broken.md" } }, null, 2)}\n`);
    try {
      const { code, report } = await readyAtOrigin(configuredDist, profilePath);
      expect(code).toBe(1);
      const point = pointOf(report, "steps");
      expect(point.status).toBe("missing");
      expect(point.why).toContain("Repair");
    } finally {
      rmSync(runbookPath, { force: true });
    }
  });

  test("a source piece taken out and rebuilt fails the check: _headers", async () => {
    const sourceHeaders = join(repo, "public", "_headers");
    const outDir = join(workspace, "source-without-headers");
    const saved = readFileSync(sourceHeaders, "utf8");
    rmSync(sourceHeaders);
    try {
      buildStarter(repo, { SITE_URL: origin }, outDir);
      const { code, report } = await readyAtOrigin(outDir);
      expect(code).toBe(1);
      const point = pointOf(report, "headers");
      expect(point.status).toBe("missing");
      expect(point.why).toContain("content-security-policy");
    } finally {
      writeFileSync(sourceHeaders, saved);
    }
  });
});

describe("the starter README states how to start a site and what changes for a client", () => {
  test("names the steps to start a site and the client changes", () => {
    const readme = readFileSync(join(STARTER, "README.md"), "utf8");
    expect(readme).toMatch(/## Start a site in a few steps/);
    expect(readme).toMatch(/## What to change for a client/);
    expect(readme).toContain("website-ready.json");
    expect(readme).toContain("bun install");
    expect(readme).toContain("web-quality ready");
  });
});

describe("the starter cookie kit follows the profile", () => {
  const purpose = {
    id: "analytics",
    name: "Analytics",
    description: "Counts visits and pages read.",
    provider: "Example Analytics",
    hosts: ["https://analytics.example"],
    storage: [
      { name: "analytics_id", type: "cookie", provider: "Example Analytics", purpose: "Counts visits", duration: "12 months" },
    ],
  };
  const embed = {
    id: "map",
    provider: "OpenStreetMap",
    kind: "map",
    title: "Map",
    src: "https://www.openstreetmap.org/export/embed.html?bbox=0",
  };
  const choice = { name: "cookie_choice", type: "cookie", provider: "This site", purpose: "Remembers your cookie choice", duration: "12 months" };

  function cookieProfile(profile: Json, withOptional: boolean): Json {
    const copy = JSON.parse(JSON.stringify(profile)) as Json;
    const notNeeded = copy["notNeeded"] as Record<string, string>;
    if (withOptional) delete notNeeded["cookies"];
    copy["cookies"] = {
      page: "/cookies",
      choice: { name: "cookie_choice", months: 12 },
      necessary: withOptional ? [choice] : [],
      necessaryHosts: ["https://eu.i.posthog.com", "https://*.ingest.de.sentry.io"],
      purposes: withOptional ? [purpose] : [],
      embeds: withOptional ? [embed] : [],
    };
    return copy;
  }

  test("no banner without optional purposes, and the cookie page says nothing optional is stored", () => {
    const home = readFileSync(join(configuredDist, "index.html"), "utf8");
    expect(home).not.toContain("data-cookie-banner");
    expect(home).not.toContain("data-cookie-settings");
    const page = readFileSync(join(configuredDist, "cookies", "index.html"), "utf8");
    expect(page).toContain("sets no optional cookies");
    expect(page).toContain("keeps nothing in your browser");
  });

  test("a declared purpose builds the banner, the cookie page from the profile and the outside placeholder", () => {
    const profilePath = join(repo, "website-ready.json");
    const outDir = join(workspace, "cookie-kit-en");
    writeFileSync(profilePath, `${JSON.stringify(cookieProfile(JSON.parse(launchedProfileText) as Json, true), null, 2)}\n`);
    try {
      buildStarter(repo, { SITE_URL: origin }, outDir);
      const home = readFileSync(join(outDir, "index.html"), "utf8");
      expect(home).toContain("data-cookie-banner");
      expect(home).toMatch(/role="dialog"/);
      expect(home).toContain("Accept all");
      expect(home).toContain("Only necessary");
      expect(home).toContain("Configure");
      expect(home).toContain("data-cookie-purpose");
      expect(home).toContain('value="analytics"');
      expect(home).not.toMatch(/data-cookie-purpose[^>]*\bchecked\b/);
      expect(home).toMatch(/<script type="module" src="\/_astro\/[^"]+\.js"><\/script>/);
      expect(home).toContain("OpenStreetMap");
      expect(home).toContain("data-embed-src");
      expect(home).not.toContain("<iframe");

      const page = readFileSync(join(outDir, "cookies", "index.html"), "utf8");
      for (const fact of ["analytics_id", "Example Analytics", "Counts visits", "12 months", "cookie_choice", "Analytics", "OpenStreetMap"]) {
        expect(page).toContain(fact);
      }
      expect(page).toContain("data-cookie-settings");

      const privacy = readFileSync(join(outDir, "privacy", "index.html"), "utf8");
      expect(privacy).toContain("Analytics");
      expect(privacy).toContain("/cookies");
    } finally {
      writeFileSync(profilePath, launchedProfileText);
    }
  });

  test("the same banner speaks Spanish when the site language is Spanish", () => {
    const profilePath = join(repo, "website-ready.json");
    const sitePath = join(repo, "src", "data", "site.ts");
    const outDir = join(workspace, "cookie-kit-es");
    const savedSite = readFileSync(sitePath, "utf8");
    writeFileSync(profilePath, `${JSON.stringify(cookieProfile(JSON.parse(launchedProfileText) as Json, true), null, 2)}\n`);
    editFile(sitePath, (text) => text.replace('export const LANGUAGE = "en";', 'export const LANGUAGE = "es";'));
    try {
      buildStarter(repo, { SITE_URL: origin }, outDir);
      const home = readFileSync(join(outDir, "index.html"), "utf8");
      expect(home).toMatch(/<html lang="es">/);
      expect(home).toContain("Aceptar todo");
      expect(home).toContain("Solo las necesarias");
      expect(home).toContain("Configurar");
      expect(home).toContain("Guardar");
      expect(home).toContain("Configuración de cookies");
      expect(home).toContain("Cargar mapa");
      expect(home).not.toContain("Only necessary");
      const page = readFileSync(join(outDir, "cookies", "index.html"), "utf8");
      expect(page).toContain("Política de cookies");
      expect(page).toContain("Mapas y vídeos de otras empresas");
    } finally {
      writeFileSync(profilePath, launchedProfileText);
      writeFileSync(sitePath, savedSite);
    }
  });
});
