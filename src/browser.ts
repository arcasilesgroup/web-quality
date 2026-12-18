// Where the browser and the accessibility engine come from.
//
// The browser is the Chromium build pinned by the `playwright-core` version in
// package.json, and nothing else, so a version of this package always measures with the
// same engine. It is installed on first use into Playwright's own cache, and never twice: a
// machine that already holds the pinned build downloads nothing. The machine's own Google
// Chrome is never launched. axe-core's source is injected into the page rather than vendored.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { chromium, type Browser, type LaunchOptions } from "playwright-core";
import { BINARY } from "./version.ts";

/** The pinned build, in Chrome's own headless mode rather than the headless shell. */
const PINNED: LaunchOptions = { channel: "chromium" };

/** The edges of the machine `openBrowser` touches, named so a test can stand in for them. */
export interface BrowserSource {
  pinnedIsInstalled(): boolean;
  launch(options: LaunchOptions): Promise<Browser>;
  installPinned(): void;
}

const requireHere = createRequire(import.meta.url);

/** Playwright's own installer, asked for the one browser this package launches. */
export function installPinned(): void {
  const version = (requireHere("playwright-core/package.json") as { version: string }).version;
  process.stderr.write(`${BINARY}: downloading the Chromium pinned by Playwright ${version}, once, into Playwright's cache…\n`);
  const installer = join(dirname(requireHere.resolve("playwright-core/package.json")), "cli.js");
  const installed = spawnSync(process.execPath, [installer, "install", "--no-shell", "--no-progress", "chromium"], {
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
  });
  if (installed.status !== 0) {
    const said = `${installed.stdout ?? ""}\n${installed.stderr ?? ""}`.trim();
    throw new Error(`the pinned Chromium did not install (${said || installed.error?.message || `exit ${String(installed.status)}`})`);
  }
}

const MACHINE: BrowserSource = {
  pinnedIsInstalled: () => existsSync(chromium.executablePath()),
  launch: (options) => chromium.launch(options),
  installPinned,
};

/** The pinned Chromium, installed first if Playwright's cache does not hold it yet. */
export async function openBrowser(source: BrowserSource = MACHINE): Promise<Browser> {
  if (!source.pinnedIsInstalled()) source.installPinned();
  return source.launch(PINNED);
}

/** axe-core's minified source, read once, injected into each page the gate opens. */
export function axeSource(): string {
  return readFileSync(requireHere.resolve("axe-core/axe.min.js"), "utf8");
}
