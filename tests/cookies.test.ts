// The cookie check's rules that need no browser: host patterns, the command line and
// the compact report. Every refusal is asserted here, before any browser opens.

import { describe, expect, test } from "bun:test";
import { hostMatches } from "../src/cookies.ts";
import { parseCookiesArgs, renderCookiesText } from "../src/cookies-cli.ts";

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
    });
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
      states: { noChoice: false, necessary: true, all: true },
    });
    expect(text).toContain("ok: false");
    expect(text).toContain("no-choice,false");
    expect(text).toContain("findings[1]{rule,state,message}:");
    expect(text).toContain("storage,no-choice,");
    expect(text).toContain("cookie check failed (storage)");
  });
});
