// The cookie check in a real browser, against the starter's own built banner: the sound
// build passes with no choice, Only necessary and Accept all; one broken rule per page
// makes it fail. The starter is built once, and each defect is the sound build with one
// edit, so a passing run proves that rule fires and that nothing else did.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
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

// The fixtures answer at once, so a short watch sees everything they do.
const WATCH_MS = 300;

async function checkDist(dist: string, useProfile: ReadyProfile = profile, options: { readonly watchMs?: number | undefined; readonly blockExternal?: boolean; readonly press?: boolean } = {}): Promise<CookieCheckReport> {
  const server = await createSiteServer(dist, 0);
  try {
    return await checkCookies({ address: `${server.url}/`, profile: useProfile, browser, blockExternal: true, watchMs: WATCH_MS, ...options });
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
    expect(report.pages.map((page) => new URL(page).pathname)).toEqual(["/", "/cookies"]);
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

/** The sound starter build with one script added to its home page. */
function planted(name: string, script: string): string {
  return variant(name, (target) => {
    writeFileSync(join(target, "planted.js"), script);
    editFile(join(target, "index.html"), (html) => html.replace("</body>", '<script type="module" src="/planted.js"></script></body>'));
  });
}

// The starter's content policy stops a script from reaching a host it does not name, so
// a planted contact with one needs a build that sends no policy.
function plantedOutside(name: string, script: string): string {
  const dist = planted(name, script);
  rmSync(join(dist, "_headers"));
  return dist;
}

// WEQ-17: the command reports undeclared local storage, session storage and IndexedDB, as
// its help page and README promise.
describe("every kind of browser storage is read", () => {
  test.each([
    ["localStorage", 'localStorage.setItem("undeclared_key", "1");'],
    ["sessionStorage", 'sessionStorage.setItem("undeclared_key", "1");'],
    ["indexedDB", 'indexedDB.open("undeclared_key");'],
  ])("an undeclared %s entry fails the check", async (type, script) => {
    const report = await checkDist(planted(`planted-${type}`, script));
    expect(report.findings.map((finding) => finding.message)).toContain(`${type} "undeclared_key" is stored in no choice but the profile does not declare it`);
    expect(report.findings.every((finding) => finding.rule === "storage" && finding.message.startsWith(type))).toBe(true);
  });

  test("storage the browser refuses to read is a finding, never an empty list", async () => {
    const dist = planted("unreadable", 'Object.defineProperty(window, "localStorage", { get() { throw new DOMException("denied", "SecurityError"); } });');
    expectRule(await checkDist(dist), "storage", "could not read localStorage");
  });
});

// WEQ-17: late contacts are seen, none is put on a button that was not pressed, and a
// state never opened is not reported as done.
describe("what was pressed and what was not", () => {
  test("a contact that starts seconds after load is seen, and belongs to no choice", async () => {
    const dist = plantedOutside("late-contact", 'setTimeout(() => void fetch("https://late.example/collect").catch(() => undefined), 2000);');
    const report = await checkDist(dist, profile, { watchMs: undefined });
    expect(report.findings.map((finding) => [finding.state, finding.message])).toEqual([["no-choice", "undeclared contact to https://late.example during no choice"]]);
  });

  test("without an Accept all button that state is never opened", async () => {
    const dist = variant("no-accept", (target) =>
      editFile(join(target, "index.html"), (html) => html.replace(/<button[^>]*data-cookie-action="accept"[^>]*>[\s\S]*?<\/button>/, "")),
    );
    const report = await checkDist(dist);
    expect(report.states.all).toBeNull();
    expect(report.states.necessary).toBe(true);
  });

  test("with press off, only the no-choice state is opened", async () => {
    const report = await checkDist(baseDist, profile, { press: false });
    expect(report.findings).toEqual([]);
    expect(report.states).toEqual({ noChoice: true, necessary: null, all: null });
  });

  test("after a press nothing reaches another origin, not even on the way out", async () => {
    let received = 0;
    const outside = createServer((_request, response) => {
      received += 1;
      response.writeHead(204, { "access-control-allow-origin": "*" }).end();
    });
    await new Promise<void>((done) => outside.listen(0, "127.0.0.1", done));
    const address = `http://127.0.0.1:${(outside.address() as AddressInfo).port}`;
    try {
      // What an analytics script does once the visitor accepts.
      const dist = plantedOutside(
        "counts-after-accept",
        `const count = () => { if (document.cookie.includes("analytics")) { void fetch("${address}/collect").catch(() => undefined); navigator.sendBeacon("${address}/leave"); } };
         window.addEventListener("cookie-choice", count); window.addEventListener("pagehide", count); count();`,
      );
      const report = await checkDist(dist, profile, { blockExternal: false });
      expectRule(report, "contact", address);
      expect(received).toBe(0);
      expect(report.notes.join(" ")).toContain("blocked from the first press on");
    } finally {
      outside.close();
    }
  });
});

// Modelled on a live banner that the starter's marks are absent from: a dialog with its
// own words, a disabled "necessary" box, a black Accept all and the choice in localStorage.
const OWN_BANNER = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Sitio</title><style>
button{font:inherit;padding:10px 16px;min-height:44px;background:#fff;color:#272727;border:1px solid #272727}
.ink{background:#272727;color:#f5f5f5}</style></head><body>
<div role="dialog" aria-modal="false" aria-labelledby="ck-title" id="banner">
<h2 id="ck-title">Preferencias de cookies</h2><p>Solo medimos si aceptas. <a href="/cookies">Política de cookies</a>.</p>
<div id="prefs" hidden>
<label><input type="checkbox" checked disabled aria-label="Necesarias"> Necesarias</label>
<label><input type="checkbox" id="analytics" aria-label="Analítica"> Analítica</label>
<button type="button" id="save">Guardar selección</button></div>
<button type="button" id="configure">Personalizar</button>
<button type="button" id="none">Rechazar todo</button>
<button type="button" class="ink" id="all">Aceptar todo</button></div>
<main><h1>Sitio</h1></main>
<footer><button type="button" id="settings">Configurar cookies</button></footer>
<script>
const banner = document.getElementById("banner"), prefs = document.getElementById("prefs");
const choose = (value) => { localStorage.setItem("arc-consent", value); localStorage.setItem("arc-consent-at", String(Date.now())); banner.hidden = true; };
if (localStorage.getItem("arc-consent")) banner.hidden = true;
document.getElementById("all").onclick = () => choose("all");
document.getElementById("none").onclick = () => choose("none");
document.getElementById("save").onclick = () => choose(document.getElementById("analytics").checked ? "all" : "none");
document.getElementById("configure").onclick = () => { prefs.hidden = false; document.getElementById("analytics").focus(); };
document.getElementById("settings").onclick = () => { banner.hidden = false; prefs.hidden = false; document.getElementById("analytics").focus(); };
</script></body></html>`;

const STORED = ["arc-consent", "arc-consent-at"].map((name) => ({
  name,
  type: "localStorage",
  provider: "Propio",
  purpose: "Guarda tu decisión",
  duration: "12 meses",
}));

function page(name: string, files: Record<string, string>): string {
  const dist = join(workspace, name);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dist, path)), { recursive: true });
    writeFileSync(join(dist, path), text);
  }
  return dist;
}

function declared(name: string, cookies: Record<string, unknown>): ReadyProfile {
  const file = join(workspace, `${name}.json`);
  writeFileSync(file, JSON.stringify({ cookies }));
  return readProfile(file);
}

// WEQ-17: the banner and its buttons are recognised as a visitor finds them or by the
// profile's names, the choice is read where the profile says it is, and the owner's
// decision on unequal buttons is shown without failing.
describe("a site with its own banner", () => {
  const cookiePage = `<!doctype html><html lang="es"><body>${STORED.map((entry) => Object.values(entry).join(" ")).join(" ")} Analítica</body></html>`;
  const own = {
    page: "/cookies",
    choice: { name: "arc-consent", months: 12 },
    necessary: STORED,
    purposes: [{ id: "analytics", name: "Analítica", hosts: [], storage: [] }],
    unequalButtons: { reason: "The owner prefers a black Accept all", date: "2026-12-30" },
  };
  // The banner stores "all" or "none", which names no purpose.
  const UNKNOWN_PURPOSE = 'the stored choice does not record purpose "analytics" as known, so a new purpose cannot ask again';
  const dist = () => page("own-banner", { "index.html": OWN_BANNER, "cookies/index.html": cookiePage });

  test("is found and pressed by its words; only its own faults are reported", async () => {
    const report = await checkDist(dist(), declared("own", own));
    expect(report.findings.map((finding) => [finding.state, finding.message])).toEqual([
      ["no-choice", 'the necessary button reads "Rechazar todo" instead of "Solo las necesarias" for language es'],
      ["no-choice", 'the configure button reads "Personalizar" instead of "Configurar" for language es'],
      ["necessary", UNKNOWN_PURPOSE],
      ["all", UNKNOWN_PURPOSE],
    ]);
    expect(report.states).toEqual({ noChoice: false, necessary: false, all: false });
    expect(report.accepted).toHaveLength(1);
    expect(report.accepted[0]?.message).toContain("the owner's decision of 2026-12-30: The owner prefers a black Accept all");
    expect(report.notes.join(" ")).toContain("could not prove it lasts 12 months");
  });

  test("passes its labels once the profile names them, and fails its buttons without a decision", async () => {
    const { unequalButtons: _decision, ...undecided } = own;
    const report = await checkDist(dist(), declared("named", { ...undecided, names: { necessary: "Rechazar todo", configure: "Personalizar" } }));
    expect([...new Set(report.findings.map((finding) => finding.rule))]).toEqual(["buttons", "choice"]);
  });
});

// WEQ-17: a site that keeps nothing may declare no cookie page, and a page on another
// address of the same owner is accepted.
describe("a site that keeps nothing", () => {
  const plain = () => page("keeps-nothing", { "index.html": '<!doctype html><html lang="en"><body><main><h1>Site</h1></main></body></html>' });

  test("passes with no cookie page declared", async () => {
    const report = await checkDist(plain(), declared("nothing", {}));
    expect(report.findings).toEqual([]);
    expect(report.pages).toHaveLength(1);
  });

  test("passes with a cookie page at another address", async () => {
    const owner = await createSiteServer(page("owner", { "legal/index.html": "<!doctype html><body>Cookies</body>" }), 0);
    try {
      const address = `${owner.url}/legal/`;
      const report = await checkDist(plain(), declared("elsewhere", { page: address }), { blockExternal: true });
      expect(report.findings).toEqual([]);
      expect(report.pages[1]).toBe(address);
    } finally {
      await owner.close();
    }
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
