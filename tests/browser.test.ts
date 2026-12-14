// Which browser a run gets, decided without one: the machine is stood in for at its edges
// (is the pinned build in the cache, does a launch succeed, the installer), and every
// launch is recorded by the channel it asked for.

import { describe, expect, test } from "bun:test";
import type { Browser, LaunchOptions } from "playwright-core";
import { openBrowser, type BrowserSource } from "../src/browser.ts";

interface Machine {
  pinnedInCache: boolean;
  systemChrome: boolean;
}

function machine(state: Machine): { source: BrowserSource; launches: string[]; installs: () => number } {
  const launches: string[] = [];
  let installs = 0;
  const source: BrowserSource = {
    pinnedIsInstalled: () => state.pinnedInCache,
    launch: async (options: LaunchOptions) => {
      const channel = options.channel ?? "default";
      launches.push(channel);
      if (channel === "chrome" && !state.systemChrome) throw new Error("Chromium distribution 'chrome' is not found");
      if (channel === "chromium" && !state.pinnedInCache) throw new Error("Executable doesn't exist");
      return { channel } as unknown as Browser;
    },
    installPinned: () => {
      installs += 1;
      state.pinnedInCache = true;
    },
  };
  return { source, launches, installs: () => installs };
}

describe("the browser a run gets", () => {
  test("a clean machine with no Chrome installs the pinned Chromium once and runs on it", async () => {
    const clean = machine({ pinnedInCache: false, systemChrome: false });
    const browser = (await openBrowser(clean.source)) as unknown as { channel: string };
    expect(browser.channel).toBe("chromium");
    expect(clean.installs()).toBe(1);
    expect(clean.launches).toEqual(["chrome", "chromium"]);
  });

  test("a machine that has run it before launches the pinned build and downloads nothing", async () => {
    const warm = machine({ pinnedInCache: true, systemChrome: true });
    await openBrowser(warm.source);
    expect(warm.launches).toEqual(["chromium"]);
    expect(warm.installs()).toBe(0);
  });

  test("a machine that ships Chrome uses it rather than downloading a second browser", async () => {
    const image = machine({ pinnedInCache: false, systemChrome: true });
    await openBrowser(image.source);
    expect(image.launches).toEqual(["chrome"]);
    expect(image.installs()).toBe(0);
  });
});
