// The cookie check: open a page in a real browser with no choice, after Only necessary
// and after Accept all, and compare what the browser stores and contacts with the
// profile's declaration. It also measures the two main buttons, checks that Configure
// opens with nothing ticked, exercises the banner with keyboard and screen reader, and
// reads the cookie page. From the first press on, no request leaves the site's origin,
// so checking a live site never starts its visitor counting.

import type { Browser, BrowserContext, Locator, Page } from "playwright-core";
import { axeSource, openBrowser } from "./browser.ts";
import { cookieButton, cookieSettings, expectedLabels, findCookieBanner } from "./cookie-controls.ts";
import { openPressGate } from "./press-gate.ts";
import type { CookieDeclaration, CookieEmbed, CookieStorageEntry, ReadyProfile } from "./ready-profile.ts";

export type CookieState = "no-choice" | "necessary" | "all" | "embed" | "cookie-page";
export type CookieRule = "declaration" | "banner" | "labels" | "buttons" | "purpose" | "storage" | "contact" | "choice" | "footer" | "cookie-page" | "embed" | "keyboard" | "screen-reader" | "network";

export interface CookieFinding {
  readonly rule: CookieRule;
  readonly state: CookieState;
  readonly message: string;
}

export interface CookieCheckReport {
  readonly ok: boolean;
  readonly target: string;
  readonly findings: readonly CookieFinding[];
  /** Broken rules the owner recorded a decision for: shown, never failing. */
  readonly accepted: readonly CookieFinding[];
  /** What this run could not see or prove. */
  readonly notes: readonly string[];
  /** Every address opened. */
  readonly pages: readonly string[];
  /** Whether each state was clean, or null when it was never opened. */
  readonly states: {
    readonly noChoice: boolean | null;
    readonly necessary: boolean | null;
    readonly all: boolean | null;
  };
}

export interface CookieCheckOptions {
  readonly address: string;
  readonly profile: ReadyProfile;
  readonly now?: Date;
  readonly browser?: Browser;
  /** Abort outside requests after recording them, from the start; tests use it to stay offline. */
  readonly blockExternal?: boolean;
  /** false opens the page with no choice only and presses nothing. */
  readonly press?: boolean;
  /** The shortest time each page is watched after it loads or after a press. */
  readonly watchMs?: number | undefined;
}

interface RecordedRequest {
  readonly url: string;
  readonly phase: string;
}

interface StorageSnapshot {
  readonly cookies: readonly { readonly name: string }[];
  readonly local: readonly string[];
  readonly session: readonly string[];
  readonly indexedDB: readonly string[];
  /** Storage the browser refused to read, so its lists prove nothing. */
  readonly unread: readonly string[];
}

/** A page is watched until this long passes without a new request. */
const QUIET_MS = 1_000;
const WATCH_MS = 3_000;
/** A page that never goes quiet is left after this long beyond its watch time. */
const MAX_EXTRA_MS = 7_000;

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

function normalisePath(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

/** Whether a request URL matches a host pattern such as https://example.com or https://*.example.com. */
export function hostMatches(pattern: string, requestUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(url.protocol)) return false;
  const trimmed = pattern.trim();
  if (trimmed === "") return false;
  if (!trimmed.includes("://")) {
    return matchesHostname(trimmed.toLowerCase(), url.hostname.toLowerCase());
  }
  let declared: URL;
  try {
    declared = new URL(trimmed.replace("*.", "wildcard."));
  } catch {
    return false;
  }
  if (declared.protocol !== url.protocol) return false;
  if (declared.port !== "" && declared.port !== url.port) return false;
  const host = declared.hostname.toLowerCase().replace(/^wildcard\./, "*.");
  return matchesHostname(host, url.hostname.toLowerCase());
}

function matchesHostname(pattern: string, hostname: string): boolean {
  if (pattern.startsWith("*.")) {
    const suffix = pattern.slice(1);
    return hostname.endsWith(suffix) && hostname.length > suffix.length;
  }
  return hostname === pattern;
}

function requestAllowed(url: string, origin: string, allowedHosts: readonly string[]): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return true;
  }
  if (!/^https?:$/.test(parsed.protocol)) return true;
  if (parsed.origin === origin) return true;
  return allowedHosts.some((pattern) => hostMatches(pattern, url));
}

function allowedStorage(entries: readonly CookieStorageEntry[]): ReadonlySet<string> {
  return new Set(entries.map((entry) => `${entry.type}:${entry.name}`));
}

function storageEntriesFor(declaration: CookieDeclaration, accepted: readonly string[]): CookieStorageEntry[] {
  const purposes = declaration.purposes.filter((purpose) => accepted.includes(purpose.id));
  return [...declaration.necessary, ...purposes.flatMap((purpose) => purpose.storage)];
}

function allowedHostsFor(declaration: CookieDeclaration, accepted: readonly string[]): string[] {
  const purposes = declaration.purposes.filter((purpose) => accepted.includes(purpose.id));
  return [...declaration.necessaryHosts, ...purposes.flatMap((purpose) => purpose.hosts)];
}

async function snapshotStorage(context: BrowserContext, page: Page): Promise<StorageSnapshot> {
  const cookies = await context.cookies();
  const storage = await page
    .evaluate(async () => {
      const unread: string[] = [];
      const read = async (type: string, names: () => string[] | Promise<string[]>): Promise<string[]> => {
        try {
          return await names();
        } catch (error) {
          unread.push(`${type}: ${String(error)}`);
          return [];
        }
      };
      const local = await read("localStorage", () => Object.keys(window.localStorage));
      const session = await read("sessionStorage", () => Object.keys(window.sessionStorage));
      // databases() refuses to run detached from window.indexedDB.
      const indexedDB = await read("indexedDB", async () => (await window.indexedDB.databases()).map((database) => database.name ?? ""));
      return { local, session, indexedDB, unread };
    })
    .catch((error: unknown) => ({ local: [], session: [], indexedDB: [], unread: [`the page's storage: ${String(error)}`] }));
  return { cookies, ...storage };
}

function storageFindings(snapshot: StorageSnapshot, allowed: ReadonlySet<string>, state: CookieState): CookieFinding[] {
  const findings: CookieFinding[] = [];
  const check = (type: string, name: string): void => {
    if (!allowed.has(`${type}:${name}`)) {
      findings.push({ rule: "storage", state, message: `${type} "${name}" is stored in ${stateLabel(state)} but the profile does not declare it` });
    }
  };
  for (const reason of snapshot.unread) findings.push({ rule: "storage", state, message: `could not read ${reason} (${stateLabel(state)})` });
  for (const cookie of snapshot.cookies) check("cookie", cookie.name);
  for (const key of snapshot.local) check("localStorage", key);
  for (const key of snapshot.session) check("sessionStorage", key);
  for (const name of snapshot.indexedDB) check("indexedDB", name);
  return findings;
}

function stateLabel(state: CookieState): string {
  if (state === "no-choice") return "no choice";
  if (state === "necessary") return "Only necessary";
  if (state === "all") return "Accept all";
  return state;
}

/**
 * One finding per undeclared origin, under the first state that saw it. A request made
 * before the press belongs to no choice, whichever button the run pressed afterwards.
 */
function contactFindings(
  requests: readonly RecordedRequest[],
  origin: string,
  allowedHosts: readonly string[],
  pressedState: CookieState,
  reported: Set<string>,
): CookieFinding[] {
  const findings: CookieFinding[] = [];
  for (const request of requests) {
    if (request.phase === "embed" || requestAllowed(request.url, origin, allowedHosts)) continue;
    const host = new URL(request.url).origin;
    if (reported.has(host)) continue;
    reported.add(host);
    const state = request.phase === "load" ? "no-choice" : pressedState;
    findings.push({ rule: "contact", state, message: `undeclared contact to ${host} during ${stateLabel(state)}` });
  }
  return findings;
}

async function axeFindingsOn(page: Page, banner: Locator): Promise<CookieFinding[]> {
  const source = axeSource();
  const injected = await page
    .evaluate(source)
    .then(() => true)
    .catch(() => false);
  if (!injected) {
    await page.addScriptTag({ content: source });
  }
  const result = await banner.evaluate(async (node, tags) => {
    const axe = (window as unknown as { axe?: { run: (context: Element, options: unknown) => Promise<{ violations: { id: string; help: string; nodes: { target: string[] }[] }[] }> } }).axe;
    if (axe === undefined) return { violations: [] };
    return axe.run(node, { runOnly: { type: "tag", values: tags } });
  }, AXE_TAGS);
  return result.violations.flatMap((violation) =>
    violation.nodes.map((node) => ({
      rule: "screen-reader" as const,
      state: "no-choice" as const,
      message: `${violation.id} on ${node.target.join(" ")}: ${violation.help}`,
    })),
  );
}

async function elementStyle(locator: ReturnType<Page["locator"]>): Promise<Record<string, string | number | boolean> | null> {
  if ((await locator.count()) === 0) return null;
  return locator.first().evaluate((node) => {
    const element = node as HTMLElement;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return {
      width: Math.round(rect.width * 100) / 100,
      height: Math.round(rect.height * 100) / 100,
      top: Math.round(rect.top * 100) / 100,
      left: Math.round(rect.left * 100) / 100,
      bottom: Math.round(rect.bottom * 100) / 100,
      right: Math.round(rect.right * 100) / 100,
      visible:
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        Number(style.opacity) > 0 &&
        rect.width > 0 &&
        rect.height > 0,
      inViewport: rect.top >= 0 && rect.left >= 0 && rect.bottom <= window.innerHeight && rect.right <= window.innerWidth,
      backgroundColor: style.backgroundColor,
      color: style.color,
      borderTopWidth: style.borderTopWidth,
      borderTopStyle: style.borderTopStyle,
      borderTopColor: style.borderTopColor,
      borderRightWidth: style.borderRightWidth,
      borderBottomWidth: style.borderBottomWidth,
      borderLeftWidth: style.borderLeftWidth,
      borderTopLeftRadius: style.borderTopLeftRadius,
      borderTopRightRadius: style.borderTopRightRadius,
      borderBottomLeftRadius: style.borderBottomLeftRadius,
      borderBottomRightRadius: style.borderBottomRightRadius,
      paddingTop: style.paddingTop,
      paddingRight: style.paddingRight,
      paddingBottom: style.paddingBottom,
      paddingLeft: style.paddingLeft,
      fontWeight: style.fontWeight,
      fontSize: style.fontSize,
      fontFamily: style.fontFamily,
      textTransform: style.textTransform,
      letterSpacing: style.letterSpacing,
      textDecorationLine: style.textDecorationLine,
      boxShadow: style.boxShadow,
      opacity: style.opacity,
    };
  });
}

function buttonDifferences(accept: Record<string, string | number | boolean>, necessary: Record<string, string | number | boolean>): string[] {
  const differences: string[] = [];
  for (const key of Object.keys(accept)) {
    if (key === "top" || key === "left" || key === "bottom" || key === "right" || key === "visible" || key === "inViewport") continue;
    const a = accept[key];
    const b = necessary[key];
    if (typeof a === "number" && typeof b === "number") {
      if (Math.abs(a - b) > 1.5) differences.push(`${key}: ${a} vs ${b}`);
      continue;
    }
    if (a !== b) differences.push(`${key}: ${String(a)} vs ${String(b)}`);
  }
  return differences;
}

interface ContextHarness {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly requests: RecordedRequest[];
  /** True once an outside connection was stopped after a press. */
  readonly blockedAfterPress: () => boolean;
  /** Call before pressing anything: from here on nothing leaves the site's origin. */
  press(phase: "pressed" | "embed"): void;
  close(): Promise<void>;
}

async function openHarness(browser: Browser, origin: string, blockExternal: boolean): Promise<ContextHarness> {
  const gate = await openPressGate(new URL(origin));
  if (blockExternal) gate.shut();
  // A service worker's requests are not reported, so a contact made through one would be missed.
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: "block",
    proxy: { server: gate.server, bypass: "<-loopback>" },
  });
  const requests: RecordedRequest[] = [];
  let phase = "load";
  context.on("request", (request) => requests.push({ url: request.url(), phase }));
  const page = await context.newPage();
  return {
    context,
    page,
    requests,
    blockedAfterPress: () => phase !== "load" && gate.refused(),
    press: (next) => {
      phase = next;
      gate.shut();
    },
    close: async () => {
      // The gate outlives the context, so what the page sends on its way out meets it shut.
      await context.close();
      await gate.close();
    },
  };
}

/** Waits for late storage and contacts: at least `watchMs`, then until no request starts for a while. */
async function settle(harness: ContextHarness, watchMs: number): Promise<void> {
  await harness.page.waitForLoadState("load").catch(() => undefined);
  const start = Date.now();
  let seen = harness.requests.length;
  let quietSince = start;
  while (Date.now() - start < watchMs + MAX_EXTRA_MS) {
    await harness.page.waitForTimeout(50);
    const now = Date.now();
    if (harness.requests.length !== seen) {
      seen = harness.requests.length;
      quietSince = now;
    }
    if (now - start >= watchMs && now - quietSince >= Math.min(QUIET_MS, watchMs)) return;
  }
}

async function visible(locator: Locator): Promise<boolean> {
  return (await locator.count()) > 0 && (await locator.isVisible());
}

async function focusIsInside(banner: Locator): Promise<boolean> {
  return (await banner.count()) > 0 && banner.evaluate((node) => node.contains(document.activeElement));
}

async function pageLanguage(page: Page): Promise<string> {
  return page.evaluate(() => document.documentElement.lang || "en");
}

interface Run {
  readonly declaration: CookieDeclaration;
  readonly origin: string;
  readonly base: string;
  readonly browser: Browser;
  readonly blockExternal: boolean;
  readonly press: boolean;
  readonly watchMs: number;
  readonly findings: CookieFinding[];
  readonly accepted: CookieFinding[];
  readonly notes: Set<string>;
  readonly reportedHosts: Set<string>;
}

function add(run: Run, rule: CookieRule, state: CookieState, message: string): void {
  run.findings.push({ rule, state, message });
}

const BLOCKED_NOTE =
  "outside requests were blocked from the first press on, so storage that another company's script would set after a choice was not seen";

async function checkButtonLabel(run: Run, button: Locator, control: "accept" | "necessary" | "configure", language: string): Promise<void> {
  const expected = expectedLabels(run.declaration.names, control, language);
  const style = await elementStyle(button);
  if (style === null || style.visible !== true || style.inViewport !== true) {
    add(run, "banner", "no-choice", `the ${control} button is not on the first screen`);
    return;
  }
  const text = (await button.innerText()).trim();
  if (!expected.includes(text)) {
    add(run, "labels", "no-choice", `the ${control} button reads "${text}" instead of "${expected.join('" or "')}" for language ${language}`);
  } else if ((await button.page().getByRole("button", { name: text, exact: true }).count()) === 0) {
    add(run, "screen-reader", "no-choice", `no button has the accessible name "${text}"`);
  }
}

interface Box {
  readonly value: string;
  readonly label: string;
  readonly checked: boolean;
}

/** The banner's choices; a disabled box is a necessary one the visitor cannot change. */
async function optionalBoxes(banner: Locator): Promise<Box[]> {
  return banner.locator("input[type=checkbox]:not(:disabled)").evaluateAll((nodes) =>
    nodes.map((node) => {
      const input = node as HTMLInputElement;
      const label = [...(input.labels ?? [])].map((element) => element.textContent ?? "").join(" ");
      return { value: input.value, label: `${input.getAttribute("aria-label") ?? ""} ${label}`, checked: input.checked || input.hasAttribute("checked") };
    }),
  );
}

async function checkBanner(run: Run, harness: ContextHarness, banner: Locator): Promise<void> {
  const { page } = harness;
  const { names, purposes, unequalButtons } = run.declaration;
  const language = await pageLanguage(page);
  const dialogName = names.banner?.[0] ?? "Cookies";
  if ((await page.getByRole("dialog", { name: dialogName }).and(banner).count()) === 0) {
    add(run, "screen-reader", "no-choice", `the banner is not a dialog with the accessible name "${dialogName}"`);
  }
  for (const control of ["accept", "necessary", "configure"] as const) {
    const button = cookieButton(banner, names, control);
    if ((await button.count()) === 0) add(run, "banner", "no-choice", `the banner has no ${control} button`);
    else await checkButtonLabel(run, button, control, language);
  }

  const acceptStyle = await elementStyle(cookieButton(banner, names, "accept"));
  const necessaryStyle = await elementStyle(cookieButton(banner, names, "necessary"));
  if (acceptStyle !== null && necessaryStyle !== null) {
    const differences = buttonDifferences(acceptStyle, necessaryStyle);
    if (differences.length > 0) {
      const message = `Accept all and Only necessary differ (${differences.join("; ")})`;
      if (unequalButtons === undefined) add(run, "buttons", "no-choice", message);
      else run.accepted.push({ rule: "buttons", state: "no-choice", message: `${message}; the owner's decision of ${unequalButtons.date}: ${unequalButtons.reason}` });
    }
  }

  const boxes = await optionalBoxes(banner);
  for (const box of boxes) {
    if (box.checked) add(run, "purpose", "no-choice", `purpose "${box.value}" arrives ticked`);
  }

  // Keyboard reaches the banner and its buttons.
  let reached = false;
  for (let index = 0; index < 60 && !reached; index += 1) {
    await page.keyboard.press("Tab");
    reached = await banner.evaluate((node) => node.contains(document.activeElement) && (document.activeElement?.matches("button, input, [data-cookie-action]") ?? false));
  }
  if (!reached) add(run, "keyboard", "no-choice", "keyboard focus never reaches the cookie banner controls");
  run.findings.push(...(await axeFindingsOn(page, banner)));

  const configure = cookieButton(banner, names, "configure");
  if (!(await visible(configure))) return;
  if (!run.press) {
    run.notes.add("nothing was pressed, so Configure and its purposes were not opened");
    return;
  }
  harness.press("pressed");
  await configure.click();
  await page.waitForTimeout(100);
  const save = cookieButton(banner, names, "save");
  const panel = banner.locator("[data-cookie-panel]");
  const opened = (await panel.count()) > 0 ? await panel.first().isVisible() : (await visible(save)) || (await banner.locator("input[type=checkbox]:not(:disabled)").count()) > 0;
  if (!opened) {
    add(run, "purpose", "no-choice", "Configure does not open the purpose panel");
    return;
  }
  if (!(await visible(save))) add(run, "purpose", "no-choice", "Configure has no visible Save button");
  if (!(await focusIsInside(banner))) add(run, "keyboard", "no-choice", "opening Configure does not move focus into the banner");
  const offered = await optionalBoxes(banner);
  for (const box of offered) {
    if (box.checked) add(run, "purpose", "no-choice", `purpose "${box.value}" arrives ticked in Configure`);
  }
  for (const purpose of purposes) {
    if (!offered.some((box) => box.value === purpose.id || box.label.includes(purpose.name))) {
      add(run, "purpose", "no-choice", `the banner has no checkbox for purpose "${purpose.id}" (value "${purpose.id}" or label "${purpose.name}")`);
    }
  }
}

async function checkFooter(run: Run, page: Page): Promise<void> {
  const settings = cookieSettings(page, run.declaration.names);
  if (!(await visible(settings))) {
    add(run, "footer", "no-choice", "Cookie settings is not visible in the footer");
    return;
  }
  const expected = expectedLabels(run.declaration.names, "settings", await pageLanguage(page));
  const text = (await settings.innerText()).trim();
  if (!expected.includes(text)) add(run, "labels", "no-choice", `footer Cookie settings reads "${text}" instead of "${expected.join('" or "')}"`);
}

/** No choice: the banner appears only when a purpose needs a yes, and nothing optional is stored or contacted. */
async function checkNoChoice(run: Run): Promise<boolean> {
  const { declaration } = run;
  const harness = await openHarness(run.browser, run.origin, run.blockExternal);
  try {
    const { page } = harness;
    await page.goto(run.base, { waitUntil: "load" });
    await settle(harness, run.watchMs);
    const banner = await findCookieBanner(page, declaration.names);
    const bannerVisible = await visible(banner);
    const hasPurposes = declaration.purposes.length > 0;
    if (hasPurposes && !bannerVisible) add(run, "banner", "no-choice", "the profile declares optional purposes but no cookie banner is visible on the first screen");
    if (!hasPurposes && bannerVisible) add(run, "banner", "no-choice", "a cookie banner is visible even though the profile declares no optional purpose");

    run.findings.push(...storageFindings(await snapshotStorage(harness.context, page), allowedStorage(declaration.necessary), "no-choice"));
    if (hasPurposes) {
      await checkFooter(run, page);
      if (bannerVisible) await checkBanner(run, harness, banner);
    }
    run.findings.push(...contactFindings(harness.requests, run.origin, allowedHostsFor(declaration, []), "no-choice", run.reportedHosts));

    for (const embed of declaration.embeds) await checkEmbed(run, harness, embed);
  } finally {
    await harness.close();
  }
  return !run.findings.some((finding) => finding.state === "no-choice");
}

/**
 * Only necessary (pressed with the keyboard) or Accept all. Answers whether the state was
 * clean, or null when its button could not be pressed and the state was never opened.
 */
async function checkChoiceState(run: Run, state: "necessary" | "all"): Promise<boolean | null> {
  const { declaration } = run;
  const { names } = declaration;
  const acceptedIds = state === "all" ? declaration.purposes.map((purpose) => purpose.id) : [];
  const allowedHosts = allowedHostsFor(declaration, acceptedIds);
  const harness = await openHarness(run.browser, run.origin, run.blockExternal);
  try {
    const { page } = harness;
    await page.goto(run.base, { waitUntil: "load" });
    await settle(harness, run.watchMs);
    const banner = await findCookieBanner(page, names);
    const button = cookieButton(banner, names, state === "all" ? "accept" : "necessary");
    if (!(await visible(button))) {
      add(run, "banner", state, `the banner has no ${stateLabel(state)} button`);
      run.findings.push(...contactFindings(harness.requests, run.origin, allowedHostsFor(declaration, []), "no-choice", run.reportedHosts));
      return null;
    }
    harness.press("pressed");
    if (state === "all") await button.click();
    else {
      await button.focus();
      await page.keyboard.press("Enter");
    }
    await settle(harness, run.watchMs);
    if (await visible(banner)) {
      if (state === "all") add(run, "banner", state, "Accept all did not close the banner");
      else add(run, "keyboard", state, "Only necessary did not close the banner when activated from the keyboard");
    }
    const allowed = allowedStorage(storageEntriesFor(declaration, acceptedIds));
    run.findings.push(...storageFindings(await snapshotStorage(harness.context, page), allowed, state));
    await checkChoice(run, harness, state);

    if (state === "all") await checkSettingsReopen(run, page, banner);
    await page.reload({ waitUntil: "load" });
    await settle(harness, run.watchMs);
    if (await visible(banner)) add(run, "choice", state, `the banner asks again on reload after ${stateLabel(state)}`);
    // What only a script loaded after the choice stores appears on the next load.
    run.findings.push(...storageFindings(await snapshotStorage(harness.context, page), allowed, state));
    // Before the press nothing is accepted; after it, the chosen purposes' hosts are.
    const beforePress = harness.requests.filter((request) => request.phase === "load");
    const afterPress = harness.requests.filter((request) => request.phase !== "load");
    run.findings.push(...contactFindings(beforePress, run.origin, allowedHostsFor(declaration, []), state, run.reportedHosts));
    run.findings.push(...contactFindings(afterPress, run.origin, allowedHosts, state, run.reportedHosts));
    if (harness.blockedAfterPress()) run.notes.add(BLOCKED_NOTE);
  } finally {
    await harness.close();
  }
  return !run.findings.some((finding) => finding.state === state);
}

async function checkSettingsReopen(run: Run, page: Page, banner: Locator): Promise<void> {
  const settings = cookieSettings(page, run.declaration.names);
  if (!(await visible(settings))) return;
  await settings.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(100);
  if (!(await visible(banner))) add(run, "keyboard", "all", "Cookie settings in the footer did not reopen the banner with the keyboard");
  else if (!(await focusIsInside(banner))) add(run, "keyboard", "all", "Cookie settings reopened the banner without moving focus into it");
}

async function runCheck(address: string, profile: ReadyProfile, browser: Browser, options: CookieCheckOptions): Promise<CookieCheckReport> {
  const declaration = profile.cookies;
  const origin = new URL(address).origin;
  const base = `${origin}/`;
  if (declaration === undefined) {
    const missing: CookieFinding = { rule: "declaration", state: "no-choice", message: "the profile declares no cookies section (cookies.page, purposes, storage)" };
    return { ok: false, target: base, findings: [missing], accepted: [], notes: [], pages: [], states: { noChoice: null, necessary: null, all: null } };
  }
  const run: Run = {
    declaration,
    origin,
    base,
    browser,
    blockExternal: options.blockExternal === true,
    press: options.press !== false,
    watchMs: options.watchMs ?? WATCH_MS,
    findings: [],
    accepted: [],
    notes: new Set(),
    reportedHosts: new Set(),
  };
  const hasPurposes = declaration.purposes.length > 0;
  const pages = [base];
  const noChoice = await checkNoChoice(run);
  let necessary: boolean | null = null;
  let all: boolean | null = null;
  if (!hasPurposes) run.notes.add("no optional purpose is declared, so there is no Only necessary or Accept all to open");
  else if (!run.press) run.notes.add("nothing was pressed, so Only necessary and Accept all were not opened");
  else {
    necessary = await checkChoiceState(run, "necessary");
    all = await checkChoiceState(run, "all");
  }
  if (declaration.page === undefined) run.notes.add("no cookie page is declared, because the profile says the site keeps nothing");
  else pages.push(await checkCookiePage(run, declaration.page));
  run.notes.add(
    declaration.page === undefined
      ? `only ${base} was opened; what other pages store or contact was not seen`
      : `storage and contacts were checked on ${base} only; the cookie page was read for its text`,
  );

  const findings = unique(run.findings);
  return {
    ok: findings.length === 0,
    target: base,
    findings,
    accepted: unique(run.accepted),
    notes: [...run.notes],
    pages,
    states: { noChoice, necessary, all },
  };
}

function unique(findings: readonly CookieFinding[]): CookieFinding[] {
  return [...new Map(findings.map((finding) => [`${finding.rule}:${finding.state}:${finding.message}`, finding])).values()];
}

/** Reads the choice from the storage type the profile declares for it. */
async function checkChoice(run: Run, harness: ContextHarness, state: "necessary" | "all"): Promise<void> {
  const { declaration } = run;
  const { name } = declaration.choice;
  const type = storageEntriesFor(declaration, declaration.purposes.map((purpose) => purpose.id)).find((entry) => entry.name === name)?.type ?? "cookie";
  const missing = `the choice ${type} "${name}" was not stored after ${stateLabel(state)}`;
  let value: string;
  if (type === "cookie") {
    const cookie = (await harness.context.cookies()).find((item) => item.name === name);
    if (cookie === undefined) return add(run, "choice", state, missing);
    if (cookie.expires < 0) return add(run, "choice", state, `the choice cookie "${name}" is a session cookie, not 12 months`);
    const days = (cookie.expires - Date.now() / 1000) / 86_400;
    if (days < 350 || days > 380) add(run, "choice", state, `the choice lasts ${Math.round(days)} days instead of 12 months`);
    value = cookie.value;
    try {
      value = decodeURIComponent(value);
    } catch {
      // A value that is not URL-encoded is already the stored text.
    }
  } else if (type === "indexedDB") {
    if (!(await snapshotStorage(harness.context, harness.page)).indexedDB.includes(name)) return add(run, "choice", state, missing);
    run.notes.add(`the choice is kept in IndexedDB "${name}": the check did not read it, so neither its 12 months nor its purposes are proven`);
    return;
  } else {
    const stored = await harness.page.evaluate(([area, key]) => window[area].getItem(key), [type, name] as const);
    if (stored === null) return add(run, "choice", state, missing);
    if (type === "sessionStorage") return add(run, "choice", state, `the choice is kept in sessionStorage "${name}", which ends with the tab, not 12 months`);
    run.notes.add(`the choice is kept in localStorage "${name}", which has no expiry, so the check could not prove it lasts 12 months`);
    value = stored;
  }
  for (const purpose of declaration.purposes) {
    if (!value.includes(purpose.id)) {
      add(run, "choice", state, `the stored choice does not record purpose "${purpose.id}" as known, so a new purpose cannot ask again`);
    }
  }
}

async function checkEmbed(run: Run, harness: ContextHarness, embed: CookieEmbed): Promise<void> {
  const report = (message: string): void => add(run, "embed", "embed", message);
  const placeholder = harness.page.locator(`[data-embed-id="${embed.id}"]`);
  if ((await placeholder.count()) === 0) return report(`the page has no placeholder for embed "${embed.id}" (${embed.provider})`);
  const before = await placeholder.first().evaluate((node) => {
    const frames = [...node.querySelectorAll("iframe, video")].map((element) => element.getAttribute("src") ?? "");
    const text = node.textContent ?? "";
    const button = node.querySelector("[data-embed-load]");
    return { frames, text, hasButton: button !== null };
  });
  if (before.frames.some((src) => src !== "")) report(`embed "${embed.id}" loads before the visitor presses its button`);
  if (!before.hasButton) report(`embed "${embed.id}" has no load button`);
  if (!before.text.includes(embed.provider)) report(`embed "${embed.id}" does not say it comes from ${embed.provider}`);
  const contacted = harness.requests.some((request) => request.phase !== "embed" && embed.hosts.some((host) => hostMatches(host, request.url)));
  if (contacted) report(`embed "${embed.id}" contacted its provider before the visitor pressed its button`);
  const button = placeholder.locator("[data-embed-load]");
  if ((await button.count()) === 0) return;
  if (!run.press) {
    run.notes.add("nothing was pressed, so no embed was loaded");
    return;
  }
  // The frame proves the press works; its request is aborted, so the check makes no
  // contact with the other company on the visitor's behalf.
  harness.press("embed");
  await button.first().focus();
  await harness.page.keyboard.press("Enter");
  await harness.page.waitForTimeout(80);
  const loaded = await placeholder.first().evaluate(
    (node, source) =>
      [...node.querySelectorAll("iframe")].some((frame) => {
        const src = frame.getAttribute("src") ?? "";
        return src === source || src.startsWith(source);
      }),
    embed.src,
  );
  if (!loaded) report(`pressing Load did not load embed "${embed.id}"`);
}

/** Opens the declared cookie page, on the site or at another address, and answers the address opened. */
async function checkCookiePage(run: Run, declared: string): Promise<string> {
  const { declaration } = run;
  const url = declared.startsWith("/") ? `${run.origin}${normalisePath(declared)}` : declared;
  const report = (message: string): void => add(run, "cookie-page", "cookie-page", message);
  const context = await run.browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
  try {
    const page = await context.newPage();
    if (run.blockExternal) {
      const own = new URL(url).origin;
      await context.route("**/*", async (route) => {
        const request = new URL(route.request().url());
        if (/^https?:$/.test(request.protocol) && request.origin !== own) await route.abort();
        else await route.continue();
      });
    }
    const response = await page.goto(url, { waitUntil: "load" });
    if (response === null || response.status() !== 200) {
      report(`the cookie page ${declared} answers ${response?.status() ?? "no response"}`);
      return url;
    }
    const text = await page.evaluate(() => document.body.innerText);
    const entries = [...declaration.necessary, ...declaration.purposes.flatMap((purpose) => purpose.storage)];
    for (const entry of entries) {
      for (const field of ["name", "provider", "purpose", "duration"] as const) {
        if (!text.includes(entry[field])) report(`the cookie page does not list ${entry.type} "${entry.name}" ${field} "${entry[field]}"`);
      }
    }
    for (const purpose of declaration.purposes) {
      if (!text.includes(purpose.name)) report(`the cookie page does not name purpose "${purpose.name}"`);
    }
    for (const embed of declaration.embeds) {
      if (!text.includes(embed.provider)) report(`the cookie page does not name ${embed.provider} for embed "${embed.id}"`);
    }
  } finally {
    await context.close();
  }
  return url;
}

/**
 * Opens the page in a real browser with no choice, Only necessary and Accept all, and
 * reports every broken rule. Outside requests are aborted from the first press on.
 */
export async function checkCookies(options: CookieCheckOptions): Promise<CookieCheckReport> {
  const browser = options.browser ?? (await openBrowser());
  const own = options.browser === undefined;
  try {
    return await runCheck(options.address, options.profile, browser, options);
  } finally {
    if (own) await browser.close();
  }
}

/** One line for a report: what the cookie check proved or the first rules it broke. */
export function cookieSummary(report: CookieCheckReport): string {
  const decisions = report.accepted.map((finding) => `shown, not failing: ${finding.message}`);
  if (!report.ok) {
    const rules = [...new Set(report.findings.map((finding) => finding.rule))];
    return [`cookie check failed (${rules.join(", ")}): ${report.findings.map((finding) => finding.message).join("; ")}`, ...decisions].join("; ");
  }
  const opened = [
    ...(report.states.necessary === null ? [] : ["Only necessary"]),
    ...(report.states.all === null ? [] : ["Accept all"]),
  ];
  const states = opened.length === 0 ? "with no choice only" : `with no choice, ${opened.join(" and ")}`;
  return [`a real browser opened the page ${states}; nothing undeclared was stored or contacted and no rule it checked is broken`, ...decisions, ...report.notes].join("; ");
}
