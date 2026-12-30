// The cookie check's rules that need no browser: host patterns, the command line and
// the compact report. Every refusal is asserted here, before any browser opens.

import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hostMatches } from "../src/cookies.ts";
import { parseCookiesArgs, renderCookiesText } from "../src/cookies-cli.ts";
import { readProfile } from "../src/ready-profile.ts";

describe("host patterns allow only the declared company", () => {
  test("exact origin, wildcard subdomain and protocol", () => {
    expect(hostMatches("https://eu.i.posthog.com", "https://eu.i.posthog.com/e/")).toBe(true);
    expect(hostMatches("https://eu.i.posthog.com", "http://eu.i.posthog.com/e/")).toBe(false);
    expect(hostMatches("https://eu.i.posthog.com", "https://app.posthog.com/e/")).toBe(false);
    expect(hostMatches("https://*.ingest.de.sentry.io", "https://o1.ingest.de.sentry.io/api/1/envelope/")).toBe(true);
    expect(hostMatches("https://*.ingest.de.sentry.io", "https://ingest.de.sentry.io/api/1/")).toBe(false);
    expect(hostMatches("analytics.example", "https://analytics.example/pixel")).toBe(true);
    expect(hostMatches("https://analytics.example", "https://analytics.example.evil.test/pixel")).toBe(false);
  });

  test("data and malformed addresses are never outside contacts", () => {
    expect(hostMatches("https://example.com", "data:text/plain,hi")).toBe(false);
    expect(hostMatches("not a host", "https://example.com/")).toBe(false);
  });
});

describe("the cookies command line", () => {
  test("reads the address, profile, repo and flags", () => {
    expect(parseCookiesArgs(["https://example.com/", "--profile", "p.json", "--repo", ".", "--json", "--quiet"])).toEqual({
      address: "https://example.com/",
      profile: "p.json",
      repo: ".",
      json: true,
      quiet: true,
      press: true,
    });
    expect(parseCookiesArgs(["https://example.com/", "--no-press"]).press).toBe(false);
  });

  test("refuses a missing, malformed or path-carrying address", () => {
    expect(() => parseCookiesArgs([])).toThrow("an address is required");
    expect(() => parseCookiesArgs(["not-here"])).toThrow("the address must be the site's origin");
    expect(() => parseCookiesArgs(["https://example.com/cookies"])).toThrow("the address must be the site's origin");
    expect(() => parseCookiesArgs(["https://example.com/", "--nope"])).toThrow("unknown flag --nope");
  });

  test("renders findings as compact rows and names the broken rules in the summary", () => {
    const text = renderCookiesText({
      ok: false,
      target: "https://example.com/",
      findings: [{ rule: "storage", state: "no-choice", message: 'cookie "leak" is stored in no choice but the profile does not declare it' }],
      accepted: [],
      notes: [],
      pages: ["https://example.com/"],
      states: { noChoice: false, necessary: true, all: null },
    });
    expect(text).toContain("ok: false");
    expect(text).toContain("no-choice,false");
    // WEQ-17: a state never opened is not printed as done, and the pages opened are named.
    expect(text).toContain("all,not opened");
    expect(text).toContain("pages[1]: https://example.com/");
    expect(text).toContain("findings[1]{rule,state,message}:");
    expect(text).toContain("storage,no-choice,");
    expect(text).toContain("cookie check failed (storage)");
  });
});

// WEQ-17: a site that keeps nothing may declare no cookie page, and a page on another
// address of the same owner is accepted.
describe("the profile's cookie page", () => {
  const read = (cookies: Record<string, unknown>) => {
    const folder = mkdtempSync(join(tmpdir(), "web-quality-profile-"));
    const file = join(folder, "website-ready.json");
    try {
      writeFileSync(file, JSON.stringify({ cookies }));
      return readProfile(file).cookies;
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };
  const choice = { name: "cookie_choice", type: "cookie", provider: "This site", purpose: "Remembers your choice", duration: "12 months" };

  test("may be left out only when nothing is kept, or be another address", () => {
    expect(read({ necessaryHosts: ["https://eu.i.posthog.com"] })?.page).toBeUndefined();
    expect(() => read({ necessary: [choice] })).toThrow("only a site that declares no storage");
    expect(read({ page: "https://owner.example/legal/cookies", necessary: [choice] })?.page).toBe("https://owner.example/legal/cookies");
    expect(() => read({ page: "legal/cookies" })).toThrow("a path such as /cookies, or an http(s) address");
  });

  test("the owner's decision on unequal buttons needs its reason and day", () => {
    expect(() => read({ unequalButtons: { date: "2026-12-30" } })).toThrow("must say why");
    expect(() => read({ unequalButtons: { reason: "The owner prefers it", date: "30 December" } })).toThrow("YYYY-MM-DD");
  });
});
