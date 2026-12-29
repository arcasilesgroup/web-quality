// The cookie check: open a page in a real browser with no choice, after Only necessary
// and after Accept all, and compare what the browser stores and contacts with the
// profile's declaration. It also measures the two main buttons, checks that Configure
// opens with nothing ticked, exercises the banner with keyboard and screen reader, and
// reads the cookie page the profile generates.

import type { Browser, BrowserContext, Page, Request as PlaywrightRequest } from "playwright-core";
import { axeSource, openBrowser } from "./browser.ts";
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
  readonly states: {
    readonly noChoice: boolean;
    readonly necessary: boolean;
    readonly all: boolean;
  };
}

export interface CookieCheckOptions {
  readonly address: string;
  readonly profile: ReadyProfile;
  readonly now?: Date;
  readonly browser?: Browser;
  /** Abort outside requests after recording them; tests use it to stay offline. */
  readonly blockExternal?: boolean;
}

interface RecordedRequest {
  readonly url: string;
  readonly phase: string;
}

interface StorageSnapshot {
  readonly cookies: readonly { readonly name: string; readonly expires: number; readonly session: boolean }[];
  readonly local: readonly string[];
  readonly session: readonly string[];
  readonly indexedDB: readonly string[];
}

interface LabelSet {
  readonly title: string;
  readonly accept: string;
  readonly necessary: string;
  readonly configure: string;
  readonly save: string;
  readonly settings: string;
  readonly cookiesLink: string;
}

const LABELS = {
  en: { title: "Cookies", accept: "Accept all", necessary: "Only necessary", configure: "Configure", save: "Save", settings: "Cookie settings", cookiesLink: "Cookies" },
  es: { title: "Cookies", accept: "Aceptar todo", necessary: "Solo las necesarias", configure: "Configurar", save: "Guardar", settings: "Configuración de cookies", cookiesLink: "Cookies" },
} as const satisfies Record<string, LabelSet>;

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

function labelSet(language: string): LabelSet {
  return language.toLowerCase().startsWith("es") ? LABELS.es : LABELS.en;
}

async function snapshotStorage(context: BrowserContext, page: Page): Promise<StorageSnapshot> {
  const cookies = (await context.cookies()).map((cookie) => ({
    name: cookie.name,
    expires: cookie.expires,
    session: cookie.expires < 0,
  }));
  const storage = await page
    .evaluate(async () => {
      const local = (() => {
        try {
          return Object.keys(window.localStorage);
        } catch {
          return [];
        }
      })();
      const session = (() => {
        try {
          return Object.keys(window.sessionStorage);
        } catch {
          return [];
        }
      })();
      const indexedDB = (() => {
        try {
          const databases = (window.indexedDB as IDBFactory & { databases?: () => Promise<{ name?: string }[]> }).databases;
          return databases === undefined ? Promise.resolve([]) : databases().then((items) => items.map((item) => item.name ?? ""));
        } catch {
          return [];
        }
      })();
      return { local, session, indexedDB: await indexedDB };
    })
    .catch(() => ({ local: [], session: [] as string[], indexedDB: [] as string[] }));
  return { cookies, local: storage.local, session: storage.session, indexedDB: storage.indexedDB.filter((name) => name !== "") };
}

function storageFindings(snapshot: StorageSnapshot, allowed: ReadonlySet<string>, state: CookieState): CookieFinding[] {
  const findings: CookieFinding[] = [];
  const check = (type: string, name: string): void => {
    if (!allowed.has(`${type}:${name}`)) {
      findings.push({ rule: "storage", state, message: `${type} "${name}" is stored in ${stateLabel(state)} but the profile does not declare it` });
    }
  };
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

function contactFindings(
  requests: readonly RecordedRequest[],
  origin: string,
  allowedHosts: readonly string[],
  state: CookieState,
  phaseFilter?: string,
): CookieFinding[] {
  const findings: CookieFinding[] = [];
  const seen = new Set<string>();
  for (const request of requests) {
    if (phaseFilter !== undefined && request.phase !== phaseFilter) continue;
    if (requestAllowed(request.url, origin, allowedHosts)) continue;
    const key = `${state}:${request.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let host = request.url;
    try {
      host = new URL(request.url).origin;
    } catch {
      // Keep the raw URL when it cannot be parsed.
    }
    findings.push({ rule: "contact", state, message: `undeclared contact to ${host} during ${stateLabel(state)}` });
  }
  return findings;
}

async function axeFindingsOn(page: Page, selector: string): Promise<CookieFinding[]> {
  const source = axeSource();
  const injected = await page
    .evaluate(source)
    .then(() => true)
    .catch(() => false);
  if (!injected) {
    await page.addScriptTag({ content: source });
  }
  const result = await page.evaluate(
    async ([contextSelector, tags]) => {
      const axe = (window as unknown as { axe?: { run: (context: Element | Document, options: unknown) => Promise<{ violations: { id: string; help: string; nodes: { target: string[] }[] }[] }> } }).axe;
      if (axe === undefined) return { violations: [] };
      const context = contextSelector === "" ? document : (document.querySelector(contextSelector) ?? document);
      return axe.run(context, { runOnly: { type: "tag", values: tags } });
    },
    [selector, [...AXE_TAGS]] as const,
  );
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
  setPhase(phase: string): void;
  blockExternal(blocked: boolean): void;
  close(): Promise<void>;
}

async function openHarness(browser: Browser, origin: string, blockExternal: boolean): Promise<ContextHarness> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const requests: RecordedRequest[] = [];
  let phase = "load";
  let blocking = blockExternal;
  await context.route("**/*", async (route) => {
    const request: PlaywrightRequest = route.request();
    const url = request.url();
    requests.push({ url, phase });
    let external = false;
    try {
      const parsed = new URL(url);
      external = /^https?:$/.test(parsed.protocol) && parsed.origin !== origin;
    } catch {
      external = false;
    }
    if (blocking && external) await route.abort();
    else await route.continue();
  });
  return {
    context,
    page,
    requests,
    setPhase: (next) => {
      phase = next;
    },
    blockExternal: (blocked) => {
      blocking = blocked;
    },
    close: () => context.close(),
  };
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("load").catch(() => undefined);
  await page.waitForTimeout(120);
}

async function visibleBanner(page: Page): Promise<boolean> {
  const banner = page.locator("[data-cookie-banner]");
  if ((await banner.count()) === 0) return false;
  return banner.first().isVisible();
}

async function runCheck(address: string, profile: ReadyProfile, browser: Browser, blockExternal: boolean): Promise<CookieCheckReport> {
  const declaration = profile.cookies;
  const findings: CookieFinding[] = [];
  const origin = new URL(address).origin;
  const base = `${origin}/`;
  const add = (rule: CookieRule, state: CookieState, message: string): void => {
    findings.push({ rule, state, message });
  };
  const stateDone = { noChoice: false, necessary: false, all: false };
  if (declaration === undefined) {
    add("declaration", "no-choice", "the profile declares no cookies section (cookies.page, purposes, storage)");
    return { ok: false, target: base, findings, states: stateDone };
  }
  const purposes = declaration.purposes;
  const hasPurposes = purposes.length > 0;

  // State 1: no choice. The banner appears only when a purpose needs a yes; nothing
  // optional is stored or contacted; Configure arrives with every box unticked; the
  // banner works with keyboard and screen reader.
  const noChoice = await openHarness(browser, origin, blockExternal);
  try {
    await noChoice.page.goto(base, { waitUntil: "load" });
    await settle(noChoice.page);
    const language = await noChoice.page.evaluate(() => document.documentElement.lang || "en");
    const labels = labelSet(language);
    const bannerVisible = await visibleBanner(noChoice.page);
    if (hasPurposes && !bannerVisible) {
      add("banner", "no-choice", "the profile declares optional purposes but no cookie banner is visible on the first screen");
    }
    if (!hasPurposes && bannerVisible) {
      add("banner", "no-choice", "a cookie banner is visible even though the profile declares no optional purpose");
    }

    const allowedNoChoice = allowedStorage(declaration.necessary);
    const noChoiceStorage = await snapshotStorage(noChoice.context, noChoice.page);
    findings.push(...storageFindings(noChoiceStorage, allowedNoChoice, "no-choice"));
    const noChoiceHosts = allowedHostsFor(declaration, []);
    findings.push(...contactFindings(noChoice.requests, origin, noChoiceHosts, "no-choice"));

    if (hasPurposes && bannerVisible) {
      const dialog = noChoice.page.getByRole("dialog", { name: labels.title, exact: false });
      if ((await dialog.count()) === 0) {
        add("screen-reader", "no-choice", `the banner is not a dialog with the accessible name "${labels.title}"`);
      }
      for (const [action, expected] of [
        ["accept", labels.accept],
        ["necessary", labels.necessary],
        ["configure", labels.configure],
      ] as const) {
        const locator = noChoice.page.locator(`[data-cookie-banner] [data-cookie-action="${action}"]`);
        if ((await locator.count()) === 0) {
          add("banner", "no-choice", `the banner has no ${action} button`);
          continue;
        }
        const info = await elementStyle(locator);
        if (info === null || info.visible !== true || info.inViewport !== true) {
          add("banner", "no-choice", `the ${action} button is not on the first screen`);
        }
        const text = (await locator.first().innerText()).trim();
        if (text !== expected) {
          add("labels", "no-choice", `the ${action} button reads "${text}" instead of "${expected}" for language ${language}`);
        }
        const accessible = await noChoice.page.getByRole("button", { name: expected, exact: true }).count();
        if (accessible === 0) {
          add("screen-reader", "no-choice", `no button has the accessible name "${expected}"`);
        }
      }

      const acceptStyle = await elementStyle(noChoice.page.locator('[data-cookie-banner] [data-cookie-action="accept"]'));
      const necessaryStyle = await elementStyle(noChoice.page.locator('[data-cookie-banner] [data-cookie-action="necessary"]'));
      if (acceptStyle !== null && necessaryStyle !== null) {
        const differences = buttonDifferences(acceptStyle, necessaryStyle);
        if (differences.length > 0) {
          add("buttons", "no-choice", `Accept all and Only necessary differ (${differences.join("; ")})`);
        }
      }

      const checkboxes = noChoice.page.locator("[data-cookie-banner] input[type=checkbox]");
      const boxes = await checkboxes.evaluateAll((nodes) =>
        nodes.map((node) => {
          const input = node as HTMLInputElement;
          return { value: input.value, checked: input.checked, attribute: input.hasAttribute("checked") };
        }),
      );
      for (const box of boxes) {
        if (box.checked || box.attribute) {
          add("purpose", "no-choice", `purpose "${box.value}" arrives ticked`);
        }
      }
      for (const purpose of purposes) {
        if (!boxes.some((box) => box.value === purpose.id)) {
          add("purpose", "no-choice", `the banner has no checkbox for purpose "${purpose.id}"`);
        }
      }

      // Keyboard reaches the banner and its buttons.
      let reached = false;
      for (let index = 0; index < 60; index += 1) {
        await noChoice.page.keyboard.press("Tab");
        const insideControl = await noChoice.page.evaluate(() => {
          const active = document.activeElement;
          if (active === null || active.closest("[data-cookie-banner]") === null) return false;
          return active.matches("[data-cookie-action]") || active.matches("input[type=checkbox]");
        });
        if (insideControl) {
          reached = true;
          break;
        }
      }
      if (!reached) add("keyboard", "no-choice", "keyboard focus never reaches the cookie banner controls");

      const configureButton = noChoice.page.locator('[data-cookie-banner] [data-cookie-action="configure"]');
      if ((await configureButton.count()) > 0) {
        await configureButton.first().click();
        await noChoice.page.waitForTimeout(60);
        const panel = noChoice.page.locator("[data-cookie-panel]");
        if ((await panel.count()) === 0 || !(await panel.first().isVisible())) {
          add("purpose", "no-choice", "Configure does not open the purpose panel");
        } else {
          const save = noChoice.page.locator('[data-cookie-banner] [data-cookie-action="save"]');
          if ((await save.count()) === 0 || !(await save.first().isVisible())) {
            add("purpose", "no-choice", "Configure has no visible Save button");
          }
          const focusInside = await noChoice.page.evaluate(
            () => document.activeElement !== null && document.activeElement.closest("[data-cookie-banner]") !== null,
          );
          if (!focusInside) add("keyboard", "no-choice", "opening Configure does not move focus into the banner");
          const afterOpen = await checkboxes.evaluateAll((nodes) =>
            nodes.map((node) => {
              const input = node as HTMLInputElement;
              return { value: input.value, checked: input.checked, attribute: input.hasAttribute("checked") };
            }),
          );
          for (const box of afterOpen) {
            if (box.checked || box.attribute) add("purpose", "no-choice", `purpose "${box.value}" arrives ticked in Configure`);
          }
        }
      }
      findings.push(...(await axeFindingsOn(noChoice.page, "[data-cookie-banner]")));
    }

    // Embeds: a map or video from another company stays a placeholder until pressed.
    for (const embed of declaration.embeds) {
      await checkEmbed(noChoice, origin, embed, findings);
    }
    stateDone.noChoice = !findings.some((finding) => finding.state === "no-choice");
  } finally {
    await noChoice.close();
  }

  if (!hasPurposes) {
    const cookiePageFindings = await checkCookiePage(browser, origin, declaration, blockExternal);
    findings.push(...cookiePageFindings);
    stateDone.necessary = true;
    stateDone.all = true;
    return finish(base, findings, stateDone);
  }

  // State 2: Only necessary, activated with the keyboard. Nothing optional is stored or
  // contacted, the choice lasts 12 months and a reload remembers it.
  const necessary = await openHarness(browser, origin, blockExternal);
  try {
    await necessary.page.goto(base, { waitUntil: "load" });
    await settle(necessary.page);
    necessary.setPhase("necessary");
    const necessaryButton = necessary.page.locator('[data-cookie-banner] [data-cookie-action="necessary"]');
    if ((await necessaryButton.count()) === 0) {
      add("banner", "necessary", "the banner has no Only necessary button");
    } else {
      await necessaryButton.first().focus();
      await necessary.page.keyboard.press("Enter");
      await necessary.page.waitForTimeout(80);
      if (await visibleBanner(necessary.page)) {
        add("keyboard", "necessary", "Only necessary did not close the banner when activated from the keyboard");
      }
    }
    const allowedNecessary = allowedStorage(storageEntriesFor(declaration, []));
    findings.push(...storageFindings(await snapshotStorage(necessary.context, necessary.page), allowedNecessary, "necessary"));
    findings.push(...contactFindings(necessary.requests, origin, allowedHostsFor(declaration, []), "necessary"));
    await checkChoice(necessary.context, declaration, "necessary", findings);
    await necessary.page.reload({ waitUntil: "load" });
    await settle(necessary.page);
    if (await visibleBanner(necessary.page)) {
      add("choice", "necessary", "the banner asks again on reload after Only necessary");
    }
    findings.push(...contactFindings(necessary.requests, origin, allowedHostsFor(declaration, []), "necessary", "necessary"));
    stateDone.necessary = !findings.some((finding) => finding.state === "necessary");
  } finally {
    await necessary.close();
  }

  // State 3: Accept all. Everything declared is allowed; nothing undeclared is stored or
  // contacted; Cookie settings in the footer reopens the choice with the keyboard; the
  // cookie page lists everything the profile declares.
  const all = await openHarness(browser, origin, blockExternal);
  try {
    await all.page.goto(base, { waitUntil: "load" });
    await settle(all.page);
    all.setPhase("all");
    const acceptButton = all.page.locator('[data-cookie-banner] [data-cookie-action="accept"]');
    if ((await acceptButton.count()) === 0) {
      add("banner", "all", "the banner has no Accept all button");
    } else {
      await acceptButton.first().click();
      await all.page.waitForTimeout(80);
      if (await visibleBanner(all.page)) add("banner", "all", "Accept all did not close the banner");
    }
    const acceptedIds = purposes.map((purpose) => purpose.id);
    const allowedAll = allowedStorage(storageEntriesFor(declaration, acceptedIds));
    findings.push(...storageFindings(await snapshotStorage(all.context, all.page), allowedAll, "all"));
    findings.push(...contactFindings(all.requests, origin, allowedHostsFor(declaration, acceptedIds), "all"));
    await checkChoice(all.context, declaration, "all", findings);

    const language = await all.page.evaluate(() => document.documentElement.lang || "en");
    const labels = labelSet(language);
    const settings = all.page.locator("footer [data-cookie-settings], [role=contentinfo] [data-cookie-settings]");
    if ((await settings.count()) === 0 || !(await settings.first().isVisible())) {
      add("footer", "all", "Cookie settings is not visible in the footer");
    } else {
      const text = (await settings.first().innerText()).trim();
      if (text !== labels.settings) {
        add("labels", "all", `footer Cookie settings reads "${text}" instead of "${labels.settings}"`);
      }
      await settings.first().focus();
      await all.page.keyboard.press("Enter");
      await all.page.waitForTimeout(80);
      if (!(await visibleBanner(all.page))) {
        add("keyboard", "all", "Cookie settings in the footer did not reopen the banner with the keyboard");
      } else {
        const focusInside = await all.page.evaluate(
          () => document.activeElement !== null && document.activeElement.closest("[data-cookie-banner]") !== null,
        );
        if (!focusInside) add("keyboard", "all", "Cookie settings reopened the banner without moving focus into it");
      }
    }
    await all.page.reload({ waitUntil: "load" });
    await settle(all.page);
    if (await visibleBanner(all.page)) add("choice", "all", "the banner asks again on reload after Accept all");
    findings.push(...contactFindings(all.requests, origin, allowedHostsFor(declaration, acceptedIds), "all", "all"));
    stateDone.all = !findings.some((finding) => finding.state === "all");
  } finally {
    await all.close();
  }

  findings.push(...(await checkCookiePage(browser, origin, declaration, blockExternal)));
  return finish(base, findings, stateDone);
}

function finish(target: string, findings: readonly CookieFinding[], states: CookieCheckReport["states"]): CookieCheckReport {
  const unique: CookieFinding[] = [];
  const seen = new Set<string>();
  for (const finding of findings) {
    const key = `${finding.rule}:${finding.state}:${finding.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(finding);
  }
  return { ok: unique.length === 0, target, findings: unique, states };
}

async function checkChoice(context: BrowserContext, declaration: CookieDeclaration, state: CookieState, findings: CookieFinding[]): Promise<void> {
  const cookies = await context.cookies();
  const cookie = cookies.find((item) => item.name === declaration.choice.name);
  if (cookie === undefined) {
    findings.push({
      rule: "choice",
      state,
      message: `the choice cookie "${declaration.choice.name}" was not stored after ${stateLabel(state)}`,
    });
    return;
  }
  if (cookie.expires < 0) {
    findings.push({ rule: "choice", state, message: `the choice cookie "${declaration.choice.name}" is a session cookie, not 12 months` });
    return;
  }
  const nowSeconds = Date.now() / 1000;
  const days = (cookie.expires - nowSeconds) / 86_400;
  if (days < 350 || days > 380) {
    findings.push({ rule: "choice", state, message: `the choice lasts ${Math.round(days)} days instead of 12 months` });
  }
  let value = cookie.value;
  try {
    value = decodeURIComponent(value);
  } catch {
    // Keep the stored text when it is not URL-encoded.
  }
  for (const purpose of declaration.purposes) {
    if (!value.includes(purpose.id)) {
      findings.push({
        rule: "choice",
        state,
        message: `the stored choice does not record purpose "${purpose.id}" as known, so a new purpose cannot ask again`,
      });
    }
  }
}

async function checkEmbed(harness: ContextHarness, origin: string, embed: CookieEmbed, findings: CookieFinding[]): Promise<void> {
  const placeholder = harness.page.locator(`[data-embed-id="${embed.id}"]`);
  if ((await placeholder.count()) === 0) {
    findings.push({ rule: "embed", state: "embed", message: `the page has no placeholder for embed "${embed.id}" (${embed.provider})` });
    return;
  }
  const before = await placeholder.first().evaluate((node) => {
    const frames = [...node.querySelectorAll("iframe, video")].map((element) => element.getAttribute("src") ?? "");
    const text = node.textContent ?? "";
    const button = node.querySelector("[data-embed-load]");
    return { frames, text, hasButton: button !== null };
  });
  if (before.frames.some((src) => src !== "")) {
    findings.push({ rule: "embed", state: "embed", message: `embed "${embed.id}" loads before the visitor presses its button` });
  }
  if (!before.hasButton) findings.push({ rule: "embed", state: "embed", message: `embed "${embed.id}" has no load button` });
  if (!before.text.includes(embed.provider)) {
    findings.push({ rule: "embed", state: "embed", message: `embed "${embed.id}" does not say it comes from ${embed.provider}` });
  }
  const button = placeholder.locator("[data-embed-load]");
  if ((await button.count()) > 0) {
    harness.setPhase("embed");
    // The placeholder proves the press creates the frame; the check itself never loads
    // the other company's page, so the check makes no contact on the visitor's behalf.
    harness.blockExternal(true);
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
    if (!loaded) findings.push({ rule: "embed", state: "embed", message: `pressing Load did not load embed "${embed.id}"` });
    const earlier = harness.requests.filter((request) => request.phase !== "embed");
    for (const request of earlier) {
      if (embed.hosts.some((host) => hostMatches(host, request.url))) {
        findings.push({
          rule: "embed",
          state: "embed",
          message: `embed "${embed.id}" contacted its provider before the visitor pressed its button`,
        });
        break;
      }
    }
  }
}

async function checkCookiePage(
  browser: Browser,
  origin: string,
  declaration: CookieDeclaration,
  blockExternal: boolean,
): Promise<CookieFinding[]> {
  const findings: CookieFinding[] = [];
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    if (blockExternal) {
      await context.route("**/*", async (route) => {
        const url = route.request().url();
        try {
          const parsed = new URL(url);
          if (/^https?:$/.test(parsed.protocol) && parsed.origin !== origin) await route.abort();
          else await route.continue();
        } catch {
          await route.continue();
        }
      });
    }
    const url = `${origin}${normalisePath(declaration.page)}`;
    const response = await page.goto(url, { waitUntil: "load" });
    if (response === null || response.status() !== 200) {
      findings.push({ rule: "cookie-page", state: "cookie-page", message: `the cookie page ${declaration.page} answers ${response?.status() ?? "no response"}` });
      return findings;
    }
    const text = await page.evaluate(() => document.body.innerText);
    const entries = [...declaration.necessary, ...declaration.purposes.flatMap((purpose) => purpose.storage)];
    for (const entry of entries) {
      for (const field of ["name", "provider", "purpose", "duration"] as const) {
        if (!text.includes(entry[field])) {
          findings.push({
            rule: "cookie-page",
            state: "cookie-page",
            message: `the cookie page does not list ${entry.type} "${entry.name}" ${field} "${entry[field]}"`,
          });
        }
      }
    }
    for (const purpose of declaration.purposes) {
      if (!text.includes(purpose.name)) {
        findings.push({ rule: "cookie-page", state: "cookie-page", message: `the cookie page does not name purpose "${purpose.name}"` });
      }
    }
    for (const embed of declaration.embeds) {
      if (!text.includes(embed.provider)) {
        findings.push({ rule: "cookie-page", state: "cookie-page", message: `the cookie page does not name ${embed.provider} for embed "${embed.id}"` });
      }
    }
  } finally {
    await context.close();
  }
  return findings;
}

/** Opens the page in a real browser with no choice, Only necessary and Accept all, and reports every broken rule. */
export async function checkCookies(options: CookieCheckOptions): Promise<CookieCheckReport> {
  const browser = options.browser ?? (await openBrowser());
  const own = options.browser === undefined;
  try {
    return await runCheck(options.address, options.profile, browser, options.blockExternal === true);
  } finally {
    if (own) await browser.close();
  }
}

/** One line for a report: what the cookie check proved or the first rules it broke. */
export function cookieSummary(report: CookieCheckReport): string {
  if (report.ok) {
    return "a real browser opened the page with no choice, Only necessary and Accept all; nothing undeclared was stored or contacted; both buttons match; no purpose arrives ticked";
  }
  const rules = [...new Set(report.findings.map((finding) => finding.rule))];
  return `cookie check failed (${rules.join(", ")}): ${report.findings.map((finding) => finding.message).join("; ")}`;
}
