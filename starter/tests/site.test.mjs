// The starter's own checks, run after `bun run build`: the ready profile is valid, the
// built folder holds every piece the website standard asks for, and the preview server
// answers with the security headers, the real 404 page and the privacy notice that the
// profile feeds.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createSiteServer, headersFor, parseHeaderRules } from "../scripts/serve.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const distRoot = resolve(root, "dist");

assert.ok(existsSync(distRoot), "dist/ is missing: run `bun run build` first");

const profile = JSON.parse(readFileSync(resolve(root, "website-ready.json"), "utf8"));
const siteUrl = (process.env.SITE_URL ?? "https://example.com").replace(/\/+$/, "");
const absolute = (path) => new URL(path, `${siteUrl}/`).href;
const read = (file) => readFileSync(resolve(distRoot, file), "utf8");
const monitoringOn = Boolean((process.env.PUBLIC_SENTRY_DSN ?? "").trim() || (process.env.PUBLIC_POSTHOG_KEY ?? "").trim());

function visibleText(html) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function builtFiles(directory, extension) {
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...builtFiles(path, extension));
    else if (entry.name.endsWith(extension)) found.push(path);
  }
  return found;
}

describe("the ready profile names the site and skips only what the standard allows", () => {
  test("names the site, its owner and the providers the monitoring setup uses", () => {
    assert.equal(typeof profile.site, "string");
    assert.equal(typeof profile.owner, "string");
    for (const role of ["errors", "visits", "watched"]) {
      assert.ok(profile.providers?.[role]?.name, `providers.${role}.name is declared`);
    }
    assert.equal(profile.providers.errors.region, "eu", "Sentry runs in the EU");
    assert.equal(profile.providers.visits.region, "eu", "PostHog runs in the EU");
    assert.equal(profile.privacy, "/privacy");
    assert.deepEqual(profile.version, { url: "/version.json", field: "commit" });
  });

  test("marks only points the standard lets a site skip, each with its reason", () => {
    const skippable = ["errors", "logs", "visits", "search", "aiAnswers", "agents", "cookies", "backup"];
    for (const [point, reason] of Object.entries(profile.notNeeded ?? {})) {
      assert.ok(skippable.includes(point), `${point} may be marked not needed`);
      assert.equal(typeof reason, "string");
      assert.ok(reason.trim().length > 0, `${point} says why it is not needed`);
    }
  });

  test("the written runbook holds the four headings the check asks for", () => {
    const runbook = readFileSync(resolve(root, profile.steps.file), "utf8");
    const headings = [...runbook.matchAll(/^#{1,6}\s+(.+)$/gm)].map((match) => match[1].trim());
    for (const heading of ["Publish", "Go back", "Repair", "Who is told"]) {
      assert.ok(
        headings.some((found) => found.toLowerCase().includes(heading.toLowerCase())),
        `RUNBOOK.md has the heading ${heading}`,
      );
    }
  });
});

describe("the built folder carries every piece the standard asks for", () => {
  const files = [
    "index.html",
    "privacy/index.html",
    "cookies/index.html",
    "404.html",
    "robots.txt",
    "sitemap.xml",
    "llms.txt",
    "version.json",
    ".well-known/security.txt",
    "_headers",
    "og-card.png",
  ];

  for (const file of files) {
    test(`dist/${file} is built`, () => {
      assert.ok(existsSync(resolve(distRoot, file)), `dist/${file} is missing`);
    });
  }
});

describe("the built pages answer like a public site", () => {
  let server;
  let base;

  before(async () => {
    server = await createSiteServer(distRoot, 0);
    base = server.url;
  });

  after(async () => {
    if (server !== undefined) await server.close();
  });

  test("the home page carries title, description, canonical, language, share data and structured data", () => {
    const html = read("index.html");
    assert.match(html, /<html lang="en">/);
    assert.match(html, /<title>[^<]+<\/title>/);
    assert.match(html, /<meta name="description" content="[^"]+">/);
    assert.ok(html.includes(`<link rel="canonical" href="${siteUrl}/">`));
    assert.ok(html.includes(`<meta property="og:image" content="${siteUrl}/og-card.png">`));
    assert.ok(html.includes(`<meta property="og:title"`));
    assert.ok(html.includes(`<meta property="og:description"`));
    assert.ok(html.includes(`href="${profile.privacy}"`), "the home page links the privacy notice");
    const jsonLd = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(jsonLd, "the home page carries JSON-LD");
    const graph = JSON.parse(jsonLd[1]);
    assert.equal(graph["@context"], "https://schema.org");
    const types = graph["@graph"].map((node) => node["@type"]);
    assert.ok(types.includes("Organization"));
    assert.ok(types.includes("WebSite"));
    assert.ok(types.includes("WebPage"));
    const organization = graph["@graph"].find((node) => node["@type"] === "Organization");
    assert.ok(organization.name);
    assert.ok(organization.url);
    assert.ok(Array.isArray(organization.sameAs) && organization.sameAs.length > 0);
  });

  test("monitoring is in the page only when its settings are set", () => {
    const html = read("index.html");
    if (monitoringOn) {
      assert.match(html, /<meta name="monitoring-errors" content="Sentry \(EU\)">/);
      assert.match(html, /<meta name="monitoring-visits" content="PostHog \(EU\), cookieless">/);
      assert.ok(html.includes(profile.providers.errors.name));
      assert.ok(html.includes(profile.providers.visits.name));
      assert.match(html, /<script type="module" src="\/_astro\/[^"]+\.js"><\/script>/);
      const scripts = builtFiles(distRoot, ".js").map((file) => readFileSync(file, "utf8")).join("\n");
      assert.ok(scripts.includes("cookieless_mode"), "the built script counts without cookies");
    } else {
      assert.doesNotMatch(html, /monitoring-errors|monitoring-visits/);
      assert.doesNotMatch(html, /<script[^>]+src=/);
      assert.ok(!html.includes("Sentry") && !html.includes("PostHog"), "the page declares no provider");
    }
  });

  test("the security headers answer on every response", async () => {
    const response = await fetch(`${base}/`);
    assert.equal(response.status, 200);
    for (const name of [
      "strict-transport-security",
      "content-security-policy",
      "x-content-type-options",
      "referrer-policy",
      "permissions-policy",
    ]) {
      assert.ok((response.headers.get(name) ?? "").trim() !== "", `${name} is sent`);
    }
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    const rules = parseHeaderRules(read("_headers"));
    const policy = headersFor(rules, "/")["content-security-policy"];
    const directives = new Map();
    for (const part of policy.split(";").map((piece) => piece.trim()).filter(Boolean)) {
      const [name, ...sources] = part.split(/\s+/);
      directives.set(name, sources);
    }
    assert.deepEqual(directives.get("default-src"), ["'self'"]);
    assert.deepEqual(directives.get("script-src"), ["'self'"], "no inline or third-party script runs");
    assert.deepEqual(directives.get("object-src"), ["'none'"]);
    const connect = directives.get("connect-src") ?? [];
    assert.ok(connect.includes("https://eu.i.posthog.com"), "PostHog EU is allowed");
    assert.ok(connect.includes("https://*.ingest.de.sentry.io"), "Sentry EU is allowed");
    assert.deepEqual(
      connect.filter((source) => !["'self'", "https://eu.i.posthog.com", "https://*.ingest.de.sentry.io"].includes(source)),
      [],
      "no other outside host is allowed",
    );
  });

  test("the privacy notice names the profile's site, owner and providers and how long data is kept", async () => {
    const response = await fetch(`${base}/privacy/`);
    assert.equal(response.status, 200);
    const text = visibleText(await response.text());
    assert.ok(text.includes(profile.site), "names the site");
    assert.ok(text.includes(profile.owner), "names the owner");
    assert.ok(text.includes(profile.providers.errors.name), "names the error provider");
    assert.ok(text.includes(profile.providers.visits.name), "names the visit provider");
    assert.match(text, /30 days/, "says how long error reports are kept");
    assert.match(text, /12 months/, "says how long page counts are kept");
    assert.match(text, /sets no cookies and stores nothing in your browser/i);
  });

  test("robots.txt allows every crawler, states Content-Signal and names the sitemap", async () => {
    const response = await fetch(`${base}/robots.txt`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^text\/plain/);
    const body = await response.text();
    assert.match(body, /^User-agent: \*$/m);
    assert.match(body, /^Allow: \/$/m);
    assert.match(body, /^Content-Signal: .*search=yes.*ai-input=yes/m);
    assert.ok(body.includes(`Sitemap: ${siteUrl}/sitemap.xml`));
  });

  test("the sitemap lists every public page with a last-modified date", async () => {
    const response = await fetch(`${base}/sitemap.xml`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^application\/xml/);
    const body = await response.text();
    assert.ok(body.includes(`<loc>${siteUrl}/</loc>`), "lists the home page");
    assert.ok(body.includes(`<loc>${siteUrl}${profile.privacy}/</loc>`), "lists the privacy page");
    assert.ok(body.includes(`<loc>${siteUrl}${profile.cookies.page}/</loc>`), "lists the cookie page");
    const urls = body.match(/<url>[\s\S]*?<\/url>/g) ?? [];
    assert.equal(urls.length, 3);
    for (const url of urls) {
      const lastmod = url.match(/<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/);
      assert.ok(lastmod, "each url carries a real last-modified date");
    }
  });

  test("llms.txt opens with a title and a summary and maps the pages", async () => {
    const response = await fetch(`${base}/llms.txt`);
    assert.equal(response.status, 200);
    assert.doesNotMatch(response.headers.get("content-type") ?? "", /text\/html/);
    const body = await response.text();
    const lines = body.split(/\r?\n/).filter((line) => line.trim() !== "");
    assert.match(lines[0], /^# \S/);
    assert.ok(lines.some((line) => line.startsWith(">")), "has a summary line");
    assert.ok(body.includes(absolute("/")), "links the home page");
    assert.ok(body.includes(absolute(`${profile.privacy}/`)), "links the privacy page");
    assert.ok(body.includes(absolute(`${profile.cookies.page}/`)), "links the cookie page");
  });

  test("the version file names the built commit and security.txt names a contact", async () => {
    const versionResponse = await fetch(`${base}/version.json`);
    assert.equal(versionResponse.status, 200);
    const version = await versionResponse.json();
    assert.equal(typeof version.commit, "string");
    assert.ok(version.commit.trim().length > 0);

    const securityResponse = await fetch(`${base}/.well-known/security.txt`);
    assert.equal(securityResponse.status, 200);
    const security = await securityResponse.text();
    assert.match(security, /^Contact: \S+/m);
    assert.match(security, /^Expires: \d{4}-\d{2}-\d{2}T/m);
  });

  test("a missing address answers 404 with the real 404 page", async () => {
    const response = await fetch(`${base}/this-address-does-not-exist`);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8");
    assert.equal(await response.text(), read("404.html"));
    assert.match(read("404.html"), /<meta name="robots" content="noindex">/);
    assert.match(read("404.html"), /<a[^>]*href="\/"[^>]*>/);
  });
});
