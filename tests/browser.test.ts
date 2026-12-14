// Which browser a run gets, decided without one: the machine is stood in for at its edges
// (is the pinned build in the cache, does a launch succeed, the installer), and every
// launch is recorded by the channel it asked for. The rule under test is the one the README
// states: one package version measures with one engine, the Chromium its Playwright pins.

import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, LaunchOptions } from "playwright-core";
import { installPinned, openBrowser, type BrowserSource } from "../src/browser.ts";

interface Machine {
  pinnedInCache: boolean;
  installFails?: string;
  launchFails?: string;
}

function machine(state: Machine): { source: BrowserSource; launches: string[]; installs: () => number } {
  const launches: string[] = [];
  let installs = 0;
  const source: BrowserSource = {
    pinnedIsInstalled: () => state.pinnedInCache,
    launch: async (options: LaunchOptions) => {
      const channel = options.channel ?? "default";
      launches.push(channel);
      if (channel !== "chromium") throw new Error(`Chromium distribution '${channel}' is not found`);
      if (!state.pinnedInCache) throw new Error("Executable doesn't exist");
      if (state.launchFails !== undefined) throw new Error(state.launchFails);
      return { channel } as unknown as Browser;
    },
    installPinned: () => {
      installs += 1;
      if (state.installFails !== undefined) throw new Error(state.installFails);
      state.pinnedInCache = true;
    },
  };
  return { source, launches, installs: () => installs };
}

describe("the browser a run gets", () => {
  test("a clean machine installs the pinned Chromium once and runs on it", async () => {
    const clean = machine({ pinnedInCache: false });
    const browser = (await openBrowser(clean.source)) as unknown as { channel: string };
    expect(browser.channel).toBe("chromium");
    expect(clean.installs()).toBe(1);
    expect(clean.launches).toEqual(["chromium"]);
  });

  test("a machine that has run it before launches the pinned build and downloads nothing", async () => {
    const warm = machine({ pinnedInCache: true });
    await openBrowser(warm.source);
    expect(warm.launches).toEqual(["chromium"]);
    expect(warm.installs()).toBe(0);
  });

  test("an install that fails stops the run and launches nothing", async () => {
    const offline = machine({ pinnedInCache: false, installFails: "the pinned Chromium did not install (getaddrinfo ENOTFOUND)" });
    await expect(openBrowser(offline.source)).rejects.toThrow("getaddrinfo ENOTFOUND");
    expect(offline.launches).toEqual([]);
  });

  test("a pinned build that will not start stops the run with the launch error, and nothing else is tried", async () => {
    const broken = machine({ pinnedInCache: true, launchFails: "Running as root without --no-sandbox is not supported" });
    await expect(openBrowser(broken.source)).rejects.toThrow("Running as root without --no-sandbox is not supported");
    expect(broken.launches).toEqual(["chromium"]);
    expect(broken.installs()).toBe(0);
  });
});

describe("Playwright's installer, when it cannot download", () => {
  test("its own reason reaches the reader, not just an exit code", () => {
    // Playwright reports an install failure on stdout as "Failed to install browsers" and exits 1;
    // an unroutable download host and an empty cache make it fail for real, with no network.
    const cache = mkdtempSync(join(tmpdir(), "web-quality-empty-cache-"));
    const saved = { path: process.env["PLAYWRIGHT_BROWSERS_PATH"], host: process.env["PLAYWRIGHT_DOWNLOAD_HOST"] };
    process.env["PLAYWRIGHT_BROWSERS_PATH"] = cache;
    process.env["PLAYWRIGHT_DOWNLOAD_HOST"] = "http://127.0.0.1:1";
    try {
      expect(() => installPinned()).toThrow("Failed to install browsers");
    } finally {
      for (const [name, value] of [["PLAYWRIGHT_BROWSERS_PATH", saved.path], ["PLAYWRIGHT_DOWNLOAD_HOST", saved.host]] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      rmSync(cache, { recursive: true, force: true });
    }
  }, 60_000);
});
