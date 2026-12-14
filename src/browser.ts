// Where the browser and the accessibility engine come from.
//
// The browser is the Chromium build pinned by the `playwright-core` version in
// package.json, so a version of this package always measures with the same engine. It is
// installed on first use into Playwright's own cache, and never twice: a machine that
// already holds the pinned build, or already has Google Chrome, downloads nothing.
// axe-core's source is injected into the page rather than vendored.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { chromium, type Browser, type LaunchOptions } from "playwright-core";

/** The pinned build, in Chrome's own headless mode rather than the headless shell. */
const PINNED: LaunchOptions = { channel: "chromium" };
/** The Google Chrome a machine already has, used only when the pinned build is absent. */
const SYSTEM_CHROME: LaunchOptions = { channel: "chrome" };

/** The edges of the machine `openBrowser` touches, named so a test can stand in for them. */
export interface BrowserSource {
  pinnedIsInstalled(): boolean;
  launch(options: LaunchOptions): Promise<Browser>;
  installPinned(): void;
}

const requireHere = createRequire(import.meta.url);

/** Playwright's own installer, asked for the one browser this package launches. */
function installPinned(): void {
  const version = (requireHere("playwright-core/package.json") as { version: string }).version;
  process.stderr.write(`web-floor: downloading the Chromium pinned by Playwright ${version}, once, into Playwright's cache…\n`);
  const installer = join(dirname(requireHere.resolve("playwright-core/package.json")), "cli.js");
  const installed = spawnSync(process.execPath, [installer, "install", "--no-shell", "chromium"], {
    stdio: ["ignore", "ignore", "pipe"],
    encoding: "utf8",
  });
  if (installed.status !== 0) {
    throw new Error(`the pinned Chromium did not install (${installed.stderr.trim() || `exit ${String(installed.status)}`})`);
  }
}

const MACHINE: BrowserSource = {
  pinnedIsInstalled: () => existsSync(chromium.executablePath()),
  launch: (options) => chromium.launch(options),
  installPinned,
};

/** The pinned Chromium if it is here, else the system Chrome, else the pinned one downloaded. */
export async function openBrowser(source: BrowserSource = MACHINE): Promise<Browser> {
  if (source.pinnedIsInstalled()) return source.launch(PINNED);
  try {
    return await source.launch(SYSTEM_CHROME);
  } catch {
    source.installPinned();
    return source.launch(PINNED);
  }
}

/** axe-core's minified source, read once, injected into each page the gate opens. */
export function axeSource(): string {
  return readFileSync(requireHere.resolve("axe-core/axe.min.js"), "utf8");
}
