#!/usr/bin/env bun
// `web-quality`: measure a page, print what was measured, exit non-zero on a defect.
// `web-quality ready <address>` is its own command, routed in `main` below.
//
// Usage errors (a flag that does not exist, a page that will not open) exit 2; a page
// that breaks a floor exits 1; a page that breaks nothing exits 0. The floors take no
// exception and nothing is suppressed: every floor finding names the page, the width and
// the measurement. Only the opt-in design pass allows a warning to be silenced, by a
// project's web-floor.config naming the check, the place and a reason.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { USAGE, UsageError, parseArgs, renderHelpJson, routesOf, validateArgs } from "./args.ts";
import { readFloorConfig } from "./config.ts";
import { runCookies } from "./cookies-cli.ts";
import { runReady } from "./ready-cli.ts";
import { runFloor } from "./floor.ts";
import { serveFolder } from "./static-server.ts";
import { readTokenColours } from "./tokens.ts";
import { type FloorResult, type FloorTarget, type Finding, type PageReport, type PassName, type TextAnchor, type Truncation } from "./types.ts";
import { BINARY, PRODUCT_NAME, packageVersion } from "./version.ts";

/** Every `.html` below a folder, labelled by the path a reader recognises. */
function pagesIn(directory: string): string[] {
  const root = resolve(directory);
  const walk = (current: string): string[] => {
    const entries = readdirSync(current, { withFileTypes: true });
    return entries.flatMap((entry) => {
      const path = join(current, entry.name);
      if (entry.isDirectory()) return walk(path);
      return extname(entry.name) === ".html" ? [path] : [];
    });
  };
  let files: string[];
  try {
    files = walk(root);
  } catch {
    throw new UsageError(`--dir ${directory} is not a folder`);
  }
  if (files.length === 0) throw new UsageError(`--dir ${directory} holds no .html file`);
  return files.sort().map((file) => relative(root, file).split("\\").join("/"));
}

/** A page's label: an index.html stands for its directory's route, anything else its path. */
function pageLabel(file: string): string {
  if (file === "index.html") return "/";
  if (file.endsWith("/index.html")) return `/${file.slice(0, -"index.html".length)}`;
  return file;
}

/** A page's URL on the local server: each path segment encoded, so every name survives. */
function servedUrl(origin: string, label: string): string {
  const encoded = label.split("/").map(encodeURIComponent).join("/");
  return `${origin}/${encoded.startsWith("/") ? encoded.slice(1) : encoded}`;
}

function isWarning(finding: Finding): boolean {
  return finding.severity === "warning";
}

/** One finding as a reader reads it: the pass, the page, the width, and what was measured. */
function findingLine(finding: Finding): string {
  const mark = isWarning(finding) ? "warning · " : "";
  return `     ${mark}${finding.check} · ${finding.page} @${finding.width}px · ${finding.message}\n`;
}

function printPage(report: PageReport, quiet: boolean): void {
  const warnings = report.findings.filter(isWarning).length;
  const state = report.findings.length === 0 ? "ok  " : report.findings.length === warnings ? "warn" : "FAIL";
  if (!quiet) process.stdout.write(`${state} ${report.page} @${report.width}px\n`);
  for (const finding of report.findings) process.stdout.write(findingLine(finding));
}

/** One report the baseline file holds, already validated: nothing in it can throw when compared. */
interface Remembered {
  readonly page: string;
  readonly width: number;
  readonly pass: PassName;
  readonly measurements: { readonly anchors: readonly TextAnchor[]; readonly truncation?: Truncation };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The entries a `--baseline` file holds, read and validated before anything is measured: a run that
 * cannot compare has nothing to learn from a browser, and a refused baseline must not turn a
 * measured run's own exit code into a usage error. Every field the comparison reads is checked
 * here, so the comparison itself works on numbers and strings rather than on unchecked JSON.
 */
function readBaseline(file: string): Remembered[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    throw new Error(`${file}: the baseline cannot be read (${error instanceof Error ? error.message : String(error)})`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`${file}: the baseline is not JSON (${error instanceof Error ? error.message : String(error)})`);
  }
  if (!isRecord(parsed)) throw new Error(`${file}: the baseline is not a JSON object, so there is nothing to compare`);
  const pages = parsed["pages"];
  if (!Array.isArray(pages)) throw new Error(`${file}: the baseline carries no pages array, so there is nothing to compare`);
  return pages.map((entry, position) => readEntry(entry, position, file));
}

function readEntry(entry: unknown, position: number, file: string): Remembered {
  const label =
    isRecord(entry) && typeof entry["page"] === "string" && typeof entry["width"] === "number"
      ? `the entry for ${entry["page"]} @${entry["width"]}px`
      : `entry ${position + 1}`;
  const refused = (detail: string): Error =>
    new Error(`${file}: ${label} ${detail}; re-record the baseline with this version's --json`);
  if (!isRecord(entry)) throw refused("is not a page report");
  const { page, width, pass, measurements } = entry;
  if (typeof page !== "string") throw refused("records no page");
  if (typeof width !== "number" || !Number.isFinite(width)) throw refused("records no width");
  if (pass !== "measure" && pass !== "reflow") throw refused("records no pass, so nothing can be paired with it");
  if (!isRecord(measurements)) throw refused("records no measurements");
  const { anchors, truncation } = measurements;
  if (!Array.isArray(anchors)) throw refused("records no anchor list");
  const checked: TextAnchor[] = [];
  for (const anchor of anchors as unknown[]) {
    if (!isRecord(anchor) || typeof anchor["key"] !== "string" || typeof anchor["x"] !== "number" || typeof anchor["y"] !== "number") {
      throw refused(`records an anchor that is not a key with an x and a y: ${JSON.stringify(anchor)}`);
    }
    checked.push({ key: anchor["key"], x: anchor["x"], y: anchor["y"] });
  }
  if (truncation === undefined) return { page, width, pass, measurements: { anchors: checked } };
  if (
    !isRecord(truncation) ||
    typeof truncation["unmeasuredRuns"] !== "number" ||
    typeof truncation["textRunCeiling"] !== "number"
  ) {
    throw refused(`records a truncation without a count and a ceiling: ${JSON.stringify(truncation)}`);
  }
  return {
    page,
    width,
    pass,
    measurements: {
      anchors: checked,
      truncation: { unmeasuredRuns: truncation["unmeasuredRuns"], textRunCeiling: truncation["textRunCeiling"] },
    },
  };
}

/**
 * How many text runs moved since the baseline, by the anchors the JSON carries, and whether the
 * comparison covers the whole page: a report cut short by the text-run ceiling is part of a page,
 * on either side, and comparing it says nothing about the runs the ceiling left out.
 */
function compareAnchors(
  remembered: readonly Remembered[],
  current: readonly PageReport[],
  baselineName: string,
): { findings: Finding[]; byReport: Map<PageReport, Finding[]>; lines: string[] } {
  const findings: Finding[] = [];
  const byReport = new Map<PageReport, Finding[]>();
  const lines: string[] = [];
  for (const report of current) {
    const before = remembered.find(
      (entry) => entry.page === report.page && entry.width === report.width && entry.pass === report.pass,
    );
    if (before === undefined) {
      lines.push(`baseline · ${report.page} @${report.width}px ${report.pass} · no entry in ${baselineName}, so nothing was compared`);
      continue;
    }
    const now = report.measurements.truncation;
    const earlier = before.measurements.truncation;
    if (now !== undefined || earlier !== undefined) {
      const sides = [
        ...(now === undefined ? [] : [`this run measured ${now.textRunCeiling} runs of text and left ${now.unmeasuredRuns} unmeasured`]),
        ...(earlier === undefined ? [] : [`the baseline ${baselineName} left ${earlier.unmeasuredRuns} of its ${earlier.textRunCeiling} unmeasured`]),
      ];
      const finding: Finding = {
        check: "coverage",
        page: report.page,
        width: report.width,
        message: `the baseline comparison of the ${report.pass} report measured part of this page: ${sides.join("; ")}`,
      };
      findings.push(finding);
      byReport.set(report, [finding]);
    }
    const anchors = new Map(before.measurements.anchors.map((anchor) => [anchor.key, anchor]));
    let moved = 0;
    let gone = 0;
    let created = 0;
    const seen = new Set<string>();
    for (const anchor of report.measurements.anchors) {
      const was = anchors.get(anchor.key);
      if (!was) {
        created += 1;
        continue;
      }
      seen.add(anchor.key);
      if (Math.abs(was.x - anchor.x) > 0.5 || Math.abs(was.y - anchor.y) > 0.5) moved += 1;
    }
    for (const key of anchors.keys()) if (!seen.has(key)) gone += 1;
    const total = report.measurements.anchors.length;
    lines.push(
      `baseline · ${report.page} @${report.width}px ${report.pass} · ${moved} of ${total} text runs moved (${gone} gone, ${created} new)`,
    );
  }
  return { findings, byReport, lines };
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  if (argv[0] === "ready") return runReady(argv.slice(1));
  if (argv[0] === "cookies") return runCookies(argv.slice(1));
  const cli = parseArgs(argv);
  if (cli.help) {
    process.stdout.write(cli.helpJson ? renderHelpJson(packageVersion()) : `${USAGE}\n`);
    return 0;
  }
  if (cli.version) {
    process.stdout.write(`${PRODUCT_NAME} ${packageVersion()}\n`);
    return 0;
  }
  let storageState: string | null = null;
  const config = await readFloorConfig(process.cwd());
  if (config !== null) {
    if (config.base !== undefined && cli.base === null && cli.dir === null) cli.base = config.base;
    if (config.routes !== undefined && cli.routes.length === 0 && cli.dir === null) cli.routes = config.routes;
    if (config.widths !== undefined && !cli.widthsGiven) cli.widths = config.widths;
    if (config.storageState !== undefined) storageState = config.storageState;
    // The config turns the opt-in design pass on only when the command line did not pick the passes itself.
    if (config.design === true && !cli.checksGiven && !cli.checks.includes("design")) {
      cli.checks = [...cli.checks, "design"];
    }
  }
  validateArgs(cli);
  const baseline = cli.baseline === null ? null : { file: cli.baseline, pages: readBaseline(cli.baseline) };
  const options = {
    widths: cli.widths,
    checks: cli.checks,
    contrastLevel: cli.level,
    tokens: cli.tokens === null ? null : readTokenColours(cli.tokens),
    storageState,
    exceptions: config?.exceptions ?? [],
    onPage: (report: PageReport) => printPage(report, cli.quiet),
  };
  let result: FloorResult;
  if (cli.dir === null) {
    result = await runFloor({ ...options, targets: routesOf(cli) });
  } else {
    const files = pagesIn(cli.dir);
    const server = await serveFolder(cli.dir);
    try {
      const targets: FloorTarget[] = files.map((file) => {
        const label = pageLabel(file);
        return { label, url: servedUrl(server.url, label) };
      });
      result = await runFloor({ ...options, targets });
    } finally {
      await server.close();
    }
  }

  const comparison = baseline === null ? null : compareAnchors(baseline.pages, result.pages, baseline.file);
  const compared = comparison?.findings ?? [];

  if (cli.json !== null) {
    const pages = result.pages.map((report) => {
      const added = comparison?.byReport.get(report) ?? [];
      return added.length === 0 ? report : { ...report, findings: [...report.findings, ...added] };
    });
    writeFileSync(cli.json, `${JSON.stringify({ pages, findings: [...result.findings, ...compared] }, null, 2)}\n`);
    if (!cli.quiet) process.stdout.write(`\nwritten: ${cli.json}\n`);
  }
  if (comparison !== null) {
    for (const finding of comparison.findings) process.stdout.write(findingLine(finding));
    for (const line of comparison.lines) process.stdout.write(`${line}\n`);
  }

  const measured = result.pages.length;
  const every = [...result.findings, ...compared];
  const problems = every.filter((finding) => !isWarning(finding));
  const warnings = every.length - problems.length;
  if (problems.length > 0) {
    process.stderr.write(`\n${BINARY}: ${problems.length} problem(s) across ${measured} page measurement(s). Fix the page; there is no waiver.\n`);
    return 1;
  }
  const warningNote = warnings === 0 ? "" : `, ${warnings} warning(s) to confirm`;
  process.stdout.write(`\n${BINARY}: ${measured} page measurement(s), 0 problems${warningNote}.\n`);
  return 0;
}

/** A refusal the reader can act on: the message, then the page that lists the flags. */
function refuse(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(error instanceof UsageError ? `${BINARY}: ${message}\n\n${USAGE}\n` : `${BINARY}: ${message}\n`);
  process.exitCode = 2;
}

try {
  process.exitCode = await main();
} catch (error) {
  refuse(error);
}
