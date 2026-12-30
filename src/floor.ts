// The run: open each page at each width in one browser, measure, and hand back
// what was measured. No judgement beyond the floors the standards name — this module
// decides *what to look at* and *in what order*, never what a page should look like.

import type { Browser, Page } from "playwright-core";
import { axeFindings } from "./axe.ts";
import { axeSource, openBrowser } from "./browser.ts";
import { collectDesignMotion, collectLayout, type LayoutData, type RunRow } from "./collect.ts";
import { contrastFindings } from "./contrast.ts";
import { decodePng } from "./png.ts";
import { resolveLinks } from "./links.ts";
import { alignmentFindings, designFindings, linkFindings, overlapFindings, reflowFindings, targetFindings, tokenFindings } from "./rules.ts";
import {
  DEFAULT_CHECKS,
  REFLOW_WIDTH,
  TEXT_RUN_CEILING,
  type CheckName,
  type DesignException,
  type Finding,
  type FloorOptions,
  type FloorResult,
  type FloorTarget,
  type Measurements,
  type PageReport,
  type TextAnchor,
} from "./types.ts";
import { VITALS_INIT, vitalsFindings, type VitalsReading } from "./vitals.ts";

const VIEWPORT_HEIGHT = 900;
/**
 * Two device pixels per CSS pixel. Text antialiasing on a 1× capture fuses ink and
 * ground into the same colours exactly when they are close, which is the case a contrast
 * floor exists to catch.
 */
const DEVICE_SCALE = 2;
/** WCAG 1.4.12: a reader may apply their own spacing; the page has to survive it. */
const TEXT_SPACING =
  "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }";
/** How long the page gets to settle before the load's layout shift is read. */
const SETTLE_MS = 250;
/** How long the layout fingerprint may take to stop moving before a page is sampled anyway. */
const SETTLE_ATTEMPTS = 30;

interface Settings {
  readonly checks: ReadonlySet<CheckName>;
  readonly contrastLevel: "aa" | "aaa";
  readonly axe: string | null;
  /** The colours the tokens file defines, or null when no file is configured. */
  readonly tokenColours: ReadonlySet<string> | null;
  /** The project's storage state path, or null when the run is anonymous. */
  readonly storageState: string | null;
  /** The design pass's allowed places from web-floor.config; read only when the pass is on. */
  readonly exceptions: readonly DesignException[];
  /** Link answers already known in this run, so the same URL is asked only once. */
  readonly linkAnswers: Map<string, number | null>;
}

/** The exceptions sent to the page: only the check and the place are read there. */
function designSettings(settings: Settings) {
  return settings.checks.has("design") ? { exceptions: settings.exceptions } : null;
}

function anchors(data: LayoutData): TextAnchor[] {
  return data.runs.flatMap((run) =>
    run.lines.map((line) => ({
      key: `${run.key}|${line.run}|${run.text.slice(0, 24)}`,
      x: line.x,
      y: line.y,
    })),
  );
}

function measurementsOf(reading: VitalsReading, data: LayoutData): Measurements {
  return {
    layoutShift: Math.round(reading.layoutShift * 10_000) / 10_000,
    largestContentfulPaint: reading.largestContentfulPaint,
    anchors: anchors(data),
    ...(data.unmeasuredRuns === 0
      ? {}
      : { truncation: { unmeasuredRuns: data.unmeasuredRuns, textRunCeiling: TEXT_RUN_CEILING } }),
  };
}

async function open(browser: Browser, target: FloorTarget, width: number, storageState: string | null): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width, height: VIEWPORT_HEIGHT },
    deviceScaleFactor: DEVICE_SCALE,
    ...(storageState === null ? {} : { storageState }),
    // Animations that move a box mid-measurement turn one page into two, and the one
    // measured is the one nobody visits. `reduce` asks the page to hold still.
    reducedMotion: "reduce",
    // axe-core is injected as a script tag; a page whose CSP forbids that would otherwise
    // lose the whole accessibility pass. Only the audit's own injection is affected.
    bypassCSP: true,
  });
  const page = await context.newPage();
  // Before the document runs, so a shift in the very first frame is still counted.
  await page.addInitScript(VITALS_INIT);
  const response = await page.goto(target.url, { waitUntil: "load" });
  if (response && response.status() >= 400) {
    await context.close();
    throw new Error(`${target.label} at ${width}px answered HTTP ${response.status()} (${target.url})`);
  }
  // A page that scrolls smoothly keeps moving after `scrollTo` returns, so the offset read
  // before a capture and the capture itself disagree. Every scroll this run makes is
  // instantaneous from here on, before the page is walked or banded.
  await page.evaluate(() => {
    for (const element of [document.documentElement, document.body]) {
      element.style.setProperty("scroll-behavior", "auto", "important");
    }
  });
  return page;
}

/** Wait for fonts and a short beat before the load's layout shift is read. */
async function settleBeforeVitals(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts?.ready.then(() => undefined)).catch(() => undefined);
  await page.waitForTimeout(SETTLE_MS);
  // The browser records a shift when it paints it, and a busy main thread or machine can still
  // owe that frame when the beat ends: read then, a page that shifted reports 0.
  await waitForPaint(page);
}

/**
 * Wait until fonts, finite animations and the layout itself have stopped moving.
 * Only the pre-collect pass reads the network: after the walk every lazy image is made
 * eager and images, background art and an idle connection are waited for once, so a
 * below-the-fold image that was not triggered yet still loads before its geometry is read.
 */
async function settle(page: Page, beforeCollect = false): Promise<void> {
  await page.evaluate(async ([attempts, collect]) => {
    if (document.fonts && typeof document.fonts.ready?.then === "function") {
      await document.fonts.ready.catch(() => undefined);
    }
    if (collect) {
      for (const image of document.images) {
        if (image.loading === "lazy" && !image.complete) image.loading = "eager";
      }
      const waitImage = (image: HTMLImageElement): Promise<void> =>
        new Promise((resolve) => {
          // A lazy image far below the fold has not started loading and never fires a load
          // event until the walk scrolls to it; waiting on it here would hang the page.
          if (image.loading === "lazy" && !image.complete && image.currentSrc === "") {
            resolve();
            return;
          }
          const done = (): void => {
            if (typeof image.decode === "function") image.decode().then(() => resolve(), () => resolve());
            else resolve();
          };
          if (image.complete) {
            done();
            return;
          }
          const timer = setTimeout(() => resolve(), 10_000);
          const finish = (): void => {
            clearTimeout(timer);
            done();
          };
          image.addEventListener("load", finish, { once: true });
          image.addEventListener("error", () => {
            clearTimeout(timer);
            resolve();
          }, { once: true });
        });
      await Promise.all([...document.images].map(waitImage));

      const backgroundUrls = new Set<string>();
      const all = document.body ? [document.body, ...document.querySelectorAll("body *")] : [];
      for (const element of all) {
        const background = getComputedStyle(element).backgroundImage;
        if (!background || background === "none") continue;
        for (const match of background.matchAll(/url\((["']?)(.*?)\1\)/g)) {
          const url = match[2];
          if (url && !url.startsWith("data:")) backgroundUrls.add(url);
        }
      }
      await Promise.all(
        [...backgroundUrls].map(
          (url) =>
            new Promise<void>((resolve) => {
              const image = new Image();
              const done = (): void => {
                if (typeof image.decode === "function") image.decode().then(() => resolve(), () => resolve());
                else resolve();
              };
              const timer = setTimeout(() => resolve(), 10_000);
              const finish = (): void => {
                clearTimeout(timer);
                done();
              };
              image.addEventListener("load", finish, { once: true });
              image.addEventListener("error", () => {
                clearTimeout(timer);
                resolve();
              }, { once: true });
              image.src = url;
              if (image.complete) finish();
            }),
        ),
      );
    }

    // Finite entrance animations and transitions are part of layout settling; infinite
    // ambient loops are not waited for, and a long one cannot hold the whole run.
    const animations = typeof document.getAnimations === "function" ? document.getAnimations() : [];
    const finite = animations.filter((animation) => {
      try {
        const timing = animation.effect?.getComputedTiming?.();
        return !(timing && (timing.endTime === Infinity || timing.iterations === Infinity));
      } catch {
        return true;
      }
    });
    if (finite.length > 0) {
      await Promise.race([
        Promise.all(finite.map((animation) => animation.finished.catch(() => undefined))),
        new Promise<void>((resolve) => setTimeout(resolve, 5000)),
      ]);
    }

    const fingerprint = (): string => {
      const root = document.documentElement;
      const body = document.body;
      let checksum = 0;
      let count = 0;
      const nodes = body ? [body, ...document.querySelectorAll("body *")] : [root];
      for (const node of nodes) {
        const rect = node.getBoundingClientRect();
        checksum =
          (Math.imul(checksum, 31) +
            Math.round(rect.left * 10) +
            Math.round(rect.top * 10) +
            Math.round(rect.width * 10) +
            Math.round(rect.height * 10)) |
          0;
        count += 1;
      }
      return `${root.scrollWidth}x${root.scrollHeight}|${body?.scrollWidth ?? 0}x${body?.scrollHeight ?? 0}|${count}|${checksum}`;
    };
    const frame = (): Promise<void> =>
      new Promise((resolve) => requestAnimationFrame(() => resolve()));
    let previous = fingerprint();
    let stable = 0;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      await frame();
      await frame();
      const current = fingerprint();
      if (current === previous) {
        stable += 1;
        if (stable >= 2) return;
      } else {
        stable = 0;
        previous = current;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }, [SETTLE_ATTEMPTS, beforeCollect] as const).catch(() => undefined);
  if (beforeCollect) await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => undefined);
  await waitForPaint(page);
}

/** Resolve after the browser has presented a fresh frame. */
async function waitForPaint(page: Page): Promise<void> {
  await page
    .evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    )
    .catch(() => undefined);
}

/** Scroll a band into view and wait for it to be laid out and painted before sampling it. */
async function scrollBandAndWait(page: Page, inner: boolean, top: number): Promise<number> {
  return page.evaluate(async ([useInner, target]) => {
    const stored = (window as unknown as { __webFloorScroller?: Element | null }).__webFloorScroller;
    const scroller = useInner && stored ? stored : null;
    const instant = (element: Element | null | undefined): void => {
      if (element instanceof HTMLElement) element.style.setProperty("scroll-behavior", "auto", "important");
    };
    instant(document.documentElement);
    instant(document.body);
    instant(stored);
    if (scroller) {
      window.scrollTo(0, 0);
      scroller.scrollTop = target;
    } else {
      if (stored) stored.scrollTop = 0;
      window.scrollTo(0, target);
    }
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    return window.scrollY + (scroller ? scroller.scrollTop : 0);
  }, [inner, top] as const);
}

/** Walk the page once, so a reveal-on-scroll section is measured after it revealed. */
async function walk(page: Page): Promise<void> {
  await page.evaluate(collectLayout, { colours: false, maxTextRuns: 0, selectionOnly: true });
  await page.evaluate(async () => {
    const instant = (element: Element | null | undefined): void => {
      if (element instanceof HTMLElement) element.style.setProperty("scroll-behavior", "auto", "important");
    };
    instant(document.documentElement);
    instant(document.body);
    const scroller = (window as unknown as { __webFloorScroller?: Element | null }).__webFloorScroller ?? null;
    instant(scroller);
    // Each step leaves 20% of the scrollport overlapping the previous one, so a reveal
    // observer still sees every part of the page while a long page takes fewer frames.
    const step = Math.max(50, Math.floor((scroller ? scroller.clientHeight : window.innerHeight) * 0.8));
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    window.scrollTo(0, 0);
    if (scroller) {
      const height = scroller.scrollHeight;
      for (let y = 0; y < height; y += step) {
        scroller.scrollTop = y;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      scroller.scrollTop = 0;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
}

async function readVitals(page: Page): Promise<VitalsReading> {
  return page.evaluate(() => {
    const vitals = (window as unknown as { __webFloorVitals?: VitalsReading }).__webFloorVitals;
    return vitals ?? { layoutShift: 0, largestContentfulPaint: null };
  });
}

/** Paint-only: the boxes and coordinates stay, the glyphs stop covering the ground. */
async function hideGlyphPaint(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const element of [document.body, ...document.querySelectorAll("body *")]) {
      const own = [...element.childNodes].some((node) => node.nodeType === 3 && (node.textContent ?? "").trim().length > 1);
      if (!own) continue;
      if (element instanceof HTMLElement) {
        element.style.setProperty("-webkit-text-fill-color", "transparent", "important");
        element.style.setProperty("text-shadow", "none", "important");
        element.style.setProperty("text-decoration-color", "transparent", "important");
      } else if (element instanceof SVGElement) {
        element.style.setProperty("fill", "transparent", "important");
        element.style.setProperty("stroke", "transparent", "important");
      }
    }
  });
}

/**
 * Pinned chrome paints over the band it floats above. `position: fixed` is hidden instead of
 * returned to static: it is out of flow, so static would put it back in and push the whole
 * document down after every coordinate has already been collected. `position: sticky` is
 * already in flow, so it is returned to static and nothing moves.
 */
async function hidePinned(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const element of [document.body, ...document.querySelectorAll("body *")]) {
      if (!(element instanceof HTMLElement)) continue;
      const position = getComputedStyle(element).position;
      if (position === "fixed") element.style.setProperty("visibility", "hidden", "important");
      else if (position === "sticky") element.style.setProperty("position", "static", "important");
    }
  });
}

/**
 * A CSS transition paints its in-between values over an `!important` declaration, so text
 * just hidden, or chrome just unpinned, is still half painted for as long as the page's own
 * duration says. Jumping each one to its end needs no wait, and reaches pseudo-elements and
 * the page's own `!important` rules, which a `transition: none` stylesheet can lose to.
 */
async function finishTransitions(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if (animation instanceof CSSTransition) animation.finish();
    }
  });
}

/**
 * The ground under every run, sampled from screenshots. One viewport-sized capture per
 * band of text, never one tall page: a tall page times a 2× scale runs past the
 * compositor's texture limit and comes back stitched, and every coordinate then points at
 * a pixel it does not describe.
 */
async function contrastPass(page: Page, data: LayoutData, where: { page: string; width: number }, level: "aa" | "aaa"): Promise<Finding[]> {
  const findings: Finding[] = [];
  const measure = async (runs: readonly RunRow[], topInDocument: number): Promise<Finding[]> => {
    // Here and not after the hiding alone: scrolling to a band can start a transition too.
    await finishTransitions(page);
    const bitmap = decodePng(await page.screenshot());
    return contrastFindings(bitmap, runs, { page: where.page, width: where.width, level, scale: DEVICE_SCALE, topInDocument });
  };

  // Fonts and layout are re-checked here, after every earlier pass has run and after the
  // glyph paint is removed, so no sample is taken while the page is still settling.
  await settle(page);
  await hideGlyphPaint(page);
  await waitForPaint(page);
  const scroller = data.scroller;
  const atTop = await scrollBandAndWait(page, scroller.inner, 0);
  // Pinned chrome needs its own ground before it is hidden from the bands below.
  const pinned = data.runs.filter((run) => run.fixed);
  if (pinned.length > 0) findings.push(...(await measure(pinned, atTop)));
  await hidePinned(page);
  await waitForPaint(page);

  // Runs inside the page-level inner scroller are banded against its content, and each
  // band scrolls that scroller to bring its runs into the capture. Runs owned by the
  // window keep the document bands. Runs inside a nested or non-chosen vertical scroll
  // container are not banded at all: the pass never scrolls those containers, so their
  // layout coordinate is not the ground the browser paints them on.
  const windowBands = new Map<number, RunRow[]>();
  const innerBands = new Map<number, RunRow[]>();
  for (const run of data.runs) {
    if (run.fixed || run.contrastBand === "none") continue;
    const inScroller = run.contrastBand === "inner";
    const bandHeight = inScroller ? scroller.bandHeight : VIEWPORT_HEIGHT;
    const offset = inScroller ? scroller.contentTop : 0;
    const band = Math.floor((run.box.y - offset) / bandHeight);
    const bands = inScroller ? innerBands : windowBands;
    const list = bands.get(band) ?? [];
    list.push(run);
    bands.set(band, list);
  }
  const ordered = [
    ...[...windowBands.entries()].map(([band, runs]) => ({
      inner: false,
      target: band * VIEWPORT_HEIGHT,
      runs,
      y: band * VIEWPORT_HEIGHT,
    })),
    ...[...innerBands.entries()].map(([band, runs]) => ({
      inner: true,
      target: band * scroller.bandHeight,
      runs,
      y: scroller.contentTop + band * scroller.bandHeight,
    })),
  ].sort((first, second) => first.y - second.y);
  for (const band of ordered) {
    const scrolledTo = await scrollBandAndWait(page, band.inner, band.target);
    findings.push(...(await measure(band.runs, scrolledTo)));
  }
  return findings;
}

/** Every pass that needs a rendered page, at one width, once. */
async function measurePage(browser: Browser, target: FloorTarget, width: number, settings: Settings): Promise<PageReport> {
  const page = await open(browser, target, width, settings.storageState);
  const where = { page: target.label, width };
  try {
    await settleBeforeVitals(page);
    const vitals = await readVitals(page);
    await walk(page);

    const design = designSettings(settings);
    if (design !== null && design.exceptions.length > 0) {
      // A selector the browser cannot parse is a configuration error, not a silent pass.
      const refused = await page.evaluate((places) => {
        for (const place of places) {
          try {
            document.createDocumentFragment().querySelector(place);
          } catch {
            return place;
          }
        }
        return null;
      }, design.exceptions.map((exception) => exception.place));
      if (refused !== null) throw new Error(`web-floor.config declares a design exception place the browser cannot parse as a selector: "${refused}"`);
    }
    // Endless motion is sampled under normal motion preferences before the settle and the
    // collect, so the reduced preference and the settling that follows hold the page still
    // for the floors.
    let motionRows: Awaited<ReturnType<typeof collectDesignMotion>> = [];
    if (design !== null) {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      try {
        motionRows = await page.evaluate(collectDesignMotion, design);
      } finally {
        await page.emulateMedia({ reducedMotion: "reduce" });
      }
    }
    // Reveals, lazy images and late fonts all settle before anything is sampled or coloured.
    await settle(page, true);
    const data = await page.evaluate(collectLayout, {
      colours: settings.tokenColours !== null,
      maxTextRuns: TEXT_RUN_CEILING,
      design,
    });
    const findings: Finding[] = [];
    const consumers = (["overlap", "contrast"] as const).filter((check) => settings.checks.has(check));
    if (data.unmeasuredRuns > 0 && consumers.length > 0) {
      findings.push({
        check: "coverage",
        page: where.page,
        width: where.width,
        message: `the collector measured ${TEXT_RUN_CEILING} runs of text and left ${data.unmeasuredRuns} unmeasured, so ${consumers.join(" and ")} measured part of this page`,
      });
    }
    if (settings.checks.has("overlap")) findings.push(...overlapFindings(data, where));
    if (settings.checks.has("touch-target")) findings.push(...targetFindings(data, where));
    if (settings.checks.has("alignment")) findings.push(...alignmentFindings(data, where));
    if (settings.checks.has("tokens") && settings.tokenColours !== null) {
      findings.push(...tokenFindings(data.colours, settings.tokenColours, where));
    }
    if (settings.checks.has("links")) {
      findings.push(...linkFindings(data, await resolveLinks(page, data.links, data.url, settings.linkAnswers), where));
    }
    if (settings.checks.has("vitals")) findings.push(...vitalsFindings(vitals, where));
    if (design !== null) findings.push(...designFindings([...data.design, ...motionRows], where));
    if (settings.checks.has("axe") && settings.axe) {
      findings.push(...(await axeFindings(page, settings.axe, { ...where, forcedColours: false })));
      await page.emulateMedia({ forcedColors: "active" });
      findings.push(...(await axeFindings(page, settings.axe, { ...where, forcedColours: true })));
      await page.emulateMedia({ forcedColors: "none" });
    }
    if (settings.checks.has("contrast")) findings.push(...(await contrastPass(page, data, where, settings.contrastLevel)));

    return { ...where, pass: "measure", findings, measurements: measurementsOf(vitals, data) };
  } finally {
    await page.context().close();
  }
}

/** WCAG 1.4.10 and 1.4.12 at their own width, whatever `--widths` asked for. */
async function measureReflow(browser: Browser, target: FloorTarget, settings: Settings): Promise<PageReport> {
  const page = await open(browser, target, REFLOW_WIDTH, settings.storageState);
  const where = { page: target.label, width: REFLOW_WIDTH };
  try {
    await settleBeforeVitals(page);
    const vitals = await readVitals(page);
    await walk(page);
    await settle(page, true);
    const scrollsSideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    // The collector measures everything in one pass; the reflow check reads only what it
    // found clipped, and pays for the rest rather than growing a second collector to keep
    // in step with the first. Clipped boxes are gathered over every element and never
    // capped, so this pass reads no truncated data and makes no coverage finding of its
    // own; the anchors it writes still carry the truncation marker when the ceiling cut
    // them short.
    const data = await page.evaluate(collectLayout, { colours: false, maxTextRuns: TEXT_RUN_CEILING });
    await page.addStyleTag({ content: TEXT_SPACING });
    const scrollsWithTextSpacing = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    return {
      ...where,
      pass: "reflow",
      findings: reflowFindings({ scrollsSideways, scrollsWithTextSpacing, clipped: data.clipped }, where),
      measurements: measurementsOf(vitals, data),
    };
  } finally {
    await page.context().close();
  }
}

/**
 * Measure every target at every width. One browser for the whole run: launching it
 * per page costs more than the measurement does.
 */
export async function runFloor(options: FloorOptions): Promise<FloorResult> {
  const checks = new Set<CheckName>(options.checks ?? DEFAULT_CHECKS);
  const settings: Settings = {
    checks,
    contrastLevel: options.contrastLevel ?? "aa",
    axe: checks.has("axe") ? axeSource() : null,
    tokenColours:
      options.tokens === undefined || options.tokens === null
        ? null
        : new Set(options.tokens.map((colour) => colour.toLowerCase())),
    storageState: options.storageState ?? null,
    exceptions: options.exceptions ?? [],
    linkAnswers: new Map(),
  };
  if (options.targets.length === 0) throw new Error("no page to measure");
  if (options.widths.length === 0) throw new Error("no width to measure at");

  const browser = await openBrowser();
  const pages: PageReport[] = [];
  try {
    for (const target of options.targets) {
      for (const width of options.widths) {
        const report = await measurePage(browser, target, width, settings);
        pages.push(report);
        options.onPage?.(report);
      }
      if (checks.has("reflow")) {
        const report = await measureReflow(browser, target, settings);
        pages.push(report);
        options.onPage?.(report);
      }
    }
  } finally {
    await browser.close();
  }
  return { pages, findings: pages.flatMap((report) => report.findings) };
}
