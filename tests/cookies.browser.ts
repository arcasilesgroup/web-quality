// The cookie check in a real browser, against the starter's own built banner: the sound
// build passes with no choice, Only necessary and Accept all; one broken rule per page
// makes it fail. The starter is built once, and each defect is the sound build with one
// edit, so a passing run proves that rule fires and that nothing else did.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Browser } from "playwright-core";
import { openBrowser } from "../src/browser.ts";
import { type CookieCheckReport, checkCookies } from "../src/cookies.ts";
import { type ReadyProfile, readProfile } from "../src/ready-profile.ts";
import { checkReady } from "../src/ready.ts";

setDefaultTimeout(120_000);

const ROOT = resolve(import.meta.dir, "..");
const STARTER = resolve(ROOT, "starter");
const SKIP = new Set(["node_modules", "dist", ".astro", ".git"]);

interface SiteServer {
  readonly url: string;
  close(): Promise<void>;
}

type CreateSiteServer = (distRoot: string, port?: number) => Promise<SiteServer>;

let workspace: string;
let siteRepo: string;
let baseDist: string;
let profile: ReadyProfile;
let browser: Browser;
let createSiteServer: CreateSiteServer;

function run(command: string, args: readonly string[], cwd: string, env: Record<string, string> = {}): void {
  const result = spawnSync(command, [...args], { cwd, encoding: "utf8", env: { ...process.env, ...env } });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed in ${cwd}:\n${result.stdout}\n${result.stderr}`);
}

function buildStarter(cwd: string, outDir: string): void {
  const astroDir = join(cwd, "node_modules", "astro");
  const manifest = JSON.parse(readFileSync(join(astroDir, "package.json"), "utf8")) as { bin: { astro: string } };
  const bin = resolve(astroDir, manifest.bin.astro);
  run(process.execPath, [bin, "build", "--outDir", outDir], cwd, {
    SITE_URL: "https://site.test",
    PUBLIC_SENTRY_DSN: "",
    PUBLIC_POSTHOG_KEY: "",
    GITHUB_SHA: "",
    CF_PAGES_COMMIT_SHA: "",
  });
}

function copyTree(from: string, to: string): void {
  cpSync(from, to, { recursive: true, filter: (source: string) => !SKIP.has(source.split(/[\\/]/).pop() ?? "") });
}

function editFile(path: string, edit: (text: string) => string): void {
  const before = readFileSync(path, "utf8");
  const after = edit(before);
  if (after === before) throw new Error(`the mutation changed nothing in ${path}`);
  writeFileSync(path, after);
}

function variant(name: string, mutate: (dist: string) => void): string {
  const dist = join(workspace, name);
  cpSync(baseDist, dist, { recursive: true });
  mutate(dist);
  return dist;
}

async function checkDist(dist: string, useProfile: ReadyProfile = profile): Promise<CookieCheckReport> {
  const server = await createSiteServer(dist, 0);
  try {
    return await checkCookies({ address: `${server.url}/`, profile: useProfile, browser, blockExternal: true });
  } finally {
    await server.close();
  }
}

function expectRule(report: CookieCheckReport, rule: string, message?: string): void {
  expect(report.ok).toBe(false);
  const found = report.findings.filter((finding) => finding.rule === rule);
  expect(found.length).toBeGreaterThan(0);
  if (message !== undefined) expect(found.some((finding) => finding.message.includes(message))).toBe(true);
}

beforeAll(async () => {
  workspace = mkdtempSync(join(tmpdir(), "web-quality-cookies-"));
  const repo = join(workspace, "site");
  siteRepo = repo;
  copyTree(STARTER, repo);
  run(process.execPath, ["install", "--frozen-lockfile"], repo);

  const profilePath = join(repo, "website-ready.json");
  const profileJson = JSON.parse(readFileSync(profilePath, "utf8")) as Record<string, unknown>;
  delete (profileJson["notNeeded"] as Record<string, string>)["cookies"];
  profileJson["cookies"] = {
    page: "/cookies",
    choice: { name: "cookie_choice", months: 12 },
    necessary: [
      { name: "cookie_choice", type: "cookie", provider: "This site", purpose: "Remembers your cookie choice", duration: "12 months" },
    ],
    necessaryHosts: ["https://eu.i.posthog.com", "https://*.ingest.de.sentry.io"],
    purposes: [
      {
        id: "analytics",
        name: "Analytics",
        description: "Counts visits and pages read.",
        provider: "Example Analytics",
        hosts: ["https://analytics.example"],
        storage: [
          { name: "analytics_id", type: "cookie", provider: "Example Analytics", purpose: "Counts visits", duration: "12 months" },
        ],
      },
    ],
    embeds: [
      {
        id: "map",
        provider: "OpenStreetMap",
        kind: "map",
        title: "Map",
        src: "https://www.openstreetmap.org/export/embed.html?bbox=0",
      },
    ],
  };
  writeFileSync(profilePath, `${JSON.stringify(profileJson, null, 2)}\n`);
  profile = readProfile(profilePath);

  baseDist = join(workspace, "dist");
  buildStarter(repo, baseDist);

  const serveModule = (await import(pathToFileURL(join(STARTER, "scripts", "serve.mjs")).href)) as { createSiteServer: CreateSiteServer };
  createSiteServer = serveModule.createSiteServer;
  browser = await openBrowser();
}, 120_000);

afterAll(async () => {
  if (browser !== undefined) await browser.close();
  if (workspace !== undefined) {
    const modules = join(workspace, "site", "node_modules");
    if (existsSync(modules)) rmSync(modules, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
  }
}, 120_000);

describe("the sound starter cookie kit passes the check in a real browser", () => {
  test("no choice, Only necessary and Accept all all pass, and the embed waits for its press", async () => {
    const report = await checkDist(baseDist);
    expect(report.findings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.states).toEqual({ noChoice: true, necessary: true, all: true });
  });

  test("the same banner passes with Spanish labels when the page language is Spanish", async () => {
    const dist = variant("spanish", (target) =>
      editFile(join(target, "index.html"), (html) =>
        html
          .replace('<html lang="en">', '<html lang="es">')
          .replaceAll("Accept all", "Aceptar todo")
          .replaceAll("Only necessary", "Solo las necesarias")
          .replace(">Configure<", ">Configurar<")
          .replace(">Save<", ">Guardar<")
          .replaceAll("Cookie settings", "Configuración de cookies"),
      ),
    );
    const report = await checkDist(dist);
    expect(report.findings).toEqual([]);
    expect(report.ok).toBe(true);
  });
});

describe("one broken cookie rule makes the check fail", () => {
  test("something undeclared is stored before a choice", async () => {
    const dist = variant("leak-storage", (target) => {
      writeFileSync(join(target, "leak.js"), 'document.cookie = "undeclared_leak=1; Path=/";\n');
      editFile(join(target, "index.html"), (html) => html.replace("</body>", '<script type="module" src="/leak.js"></script></body>'));
    });
    expectRule(await checkDist(dist), "storage", "undeclared_leak");
  });

  test("something undeclared is contacted before a choice", async () => {
    const dist = variant("leak-contact", (target) => {
      writeFileSync(join(target, "contact.js"), 'void fetch("https://eu.i.posthog.com/collect").catch(() => undefined);\n');
      editFile(join(target, "index.html"), (html) => html.replace("</body>", '<script type="module" src="/contact.js"></script></body>'));
    });
    const undeclared = JSON.parse(JSON.stringify(profile)) as { cookies: { necessaryHosts: string[] } };
    undeclared.cookies.necessaryHosts = [];
    expectRule(await checkDist(dist, undeclared as unknown as ReadyProfile), "contact", "eu.i.posthog.com");
  });

  test("Accept all and Only necessary differ in shape, colour or size", async () => {
    const dist = variant("unequal-buttons", (target) => {
      writeFileSync(
        join(target, "override.css"),
        '.cookie-action[data-cookie-action="accept"] { padding: 1.2rem 2rem; font-weight: 800; background: rgb(180, 0, 0); border-radius: 0; }\n',
      );
      editFile(join(target, "index.html"), (html) => html.replace("</head>", '<link rel="stylesheet" href="/override.css"></head>'));
    });
    expectRule(await checkDist(dist), "buttons", "Accept all and Only necessary differ");
  });

  test("a purpose arrives ticked in Configure", async () => {
    const dist = variant("purpose-ticked", (target) =>
      editFile(join(target, "index.html"), (html) => html.replace("data-cookie-purpose", "data-cookie-purpose checked")),
    );
    expectRule(await checkDist(dist), "purpose", "arrives ticked");
  });

  test("an outside map loads before the visitor presses its placeholder", async () => {
    const dist = variant("embed-early", (target) =>
      editFile(join(target, "index.html"), (html) =>
        html.replace(
          /(<div class="embed-placeholder"[^>]*>)/,
          '$1<iframe src="https://www.openstreetmap.org/export/embed.html?bbox=0" title="Map"></iframe>',
        ),
      ),
    );
    expectRule(await checkDist(dist), "embed", "loads before");
  });

  test("a banner shows even though the profile declares no optional purpose", async () => {
    const noPurposes = JSON.parse(JSON.stringify(profile)) as { cookies: { purposes: unknown[] } };
    noPurposes.cookies.purposes = [];
    expectRule(await checkDist(baseDist, noPurposes as unknown as ReadyProfile), "banner", "no optional purpose");
  });

  test("no banner is visible when the profile declares an optional purpose", async () => {
    const dist = variant("no-banner", (target) =>
      editFile(join(target, "index.html"), (html) => html.replace(/<section[^>]*data-cookie-banner[\s\S]*?<\/section>/, "")),
    );
    expectRule(await checkDist(dist), "banner", "no cookie banner is visible");
  });

  test("a declared map has no placeholder on the page", async () => {
    const dist = variant("no-embed", (target) =>
      editFile(join(target, "index.html"), (html) => html.replace(/<div[^>]*class="embed-placeholder"[\s\S]*?<\/div>/, "")),
    );
    expectRule(await checkDist(dist), "embed", "no placeholder");
  });

  test("Cookie settings is missing from the footer", async () => {
    const dist = variant("no-footer-settings", (target) =>
      editFile(join(target, "index.html"), (html) =>
        html.replace(/<button[^>]*data-cookie-settings[^>]*>[\s\S]*?<\/button>/, ""),
      ),
    );
    expectRule(await checkDist(dist), "footer", "Cookie settings is not visible in the footer");
  });

  test("the choice lasts less than 12 months", async () => {
    const dist = variant("short-choice", (target) =>
      editFile(join(target, "index.html"), (html) => html.replace('data-cookie-months="12"', 'data-cookie-months="3"')),
    );
    expectRule(await checkDist(dist), "choice", "instead of 12 months");
  });

  test("the cookie page leaves out a declared storage entry", async () => {
    const dist = variant("cookie-page-omits", (target) =>
      editFile(join(target, "cookies", "index.html"), (html) => html.replaceAll("analytics_id", "old_id")),
    );
    expectRule(await checkDist(dist), "cookie-page", "analytics_id");
  });

  test("a button carries the wrong label for the page language", async () => {
    const dist = variant("wrong-label", (target) =>
      editFile(join(target, "index.html"), (html) => html.replace("Accept all", "OK")),
    );
    expectRule(await checkDist(dist), "labels", "Accept all");
  });

  test("keyboard focus cannot reach the banner", async () => {
    const dist = variant("no-keyboard-banner", (target) =>
      editFile(join(target, "index.html"), (html) => html.replaceAll('<button type="button"', '<button type="button" tabindex="-1"')),
    );
    expectRule(await checkDist(dist), "keyboard", "keyboard focus never reaches");
  });

  test("the banner has no accessible dialog name for a screen reader", async () => {
    const dist = variant("no-dialog-name", (target) =>
      editFile(join(target, "index.html"), (html) => html.replace('aria-labelledby="cookie-banner-title"', "")),
    );
    expectRule(await checkDist(dist), "screen-reader");
  });
});

describe("the ready check's cookies point runs the browser check", () => {
  test("a declared cookie kit reports works with the browser evidence", async () => {
    const server = await createSiteServer(baseDist, 0);
    try {
      const withoutEmbeds = JSON.parse(JSON.stringify(profile)) as { cookies: { embeds: unknown[] } };
      withoutEmbeds.cookies.embeds = [];
      const report = await checkReady({ address: `${server.url}/`, profile: withoutEmbeds as unknown as ReadyProfile, repoDir: siteRepo });
      const point = report.points.find((item) => item.id === "cookies");
      expect(point?.status).toBe("works");
      expect(point?.why).toContain("real browser");
    } finally {
      await server.close();
    }
  });
});

describe("the starter banner asks again for a new purpose and keeps 12 months", () => {
  test("a stored choice still shows the banner when a new purpose is added to the page", async () => {
    const server = await createSiteServer(baseDist, 0);
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(`${server.url}/`, { waitUntil: "load" });
      await page.locator('[data-cookie-banner] [data-cookie-action="accept"]').click();
      await page.waitForTimeout(80);
      await expect(page.locator("[data-cookie-banner]").isVisible()).resolves.toBe(false);
      const cookies = await context.cookies();
      const choice = cookies.find((cookie) => cookie.name === "cookie_choice");
      expect(choice).toBeDefined();
      expect(choice?.expires).toBeGreaterThan(Date.now() / 1000 + 350 * 86_400);

      editFile(join(baseDist, "index.html"), (html) =>
        html.replace(
          "</fieldset>",
          '<label class="cookie-purpose"><input type="checkbox" name="cookie-purpose" value="personalisation" data-cookie-purpose /><span>Personalisation</span></label></fieldset>',
        ),
      );
      try {
        await page.reload({ waitUntil: "load" });
        await page.waitForTimeout(120);
        await expect(page.locator("[data-cookie-banner]").isVisible()).resolves.toBe(true);
        const newPurpose = page.locator('[data-cookie-banner] [data-cookie-purpose][value="personalisation"]');
        await expect(newPurpose.isChecked()).resolves.toBe(false);
      } finally {
        const html = readFileSync(join(baseDist, "index.html"), "utf8");
        writeFileSync(
          join(baseDist, "index.html"),
          html.replace(
            /<label class="cookie-purpose"><input type="checkbox" name="cookie-purpose" value="personalisation" data-cookie-purpose \/><span>Personalisation<\/span><\/label>/,
            "",
          ),
        );
      }
    } finally {
      await context.close();
      await server.close();
    }
  });
});
