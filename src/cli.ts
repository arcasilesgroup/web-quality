#!/usr/bin/env bun
// `web-floor`: measure a page, print what was measured, exit non-zero on a defect.
//
// Usage errors (a flag that does not exist, a page that will not open) exit 2; a page
// that breaks a floor exits 1; a page that breaks nothing exits 0. Nothing is waived and
// nothing is suppressed: every finding names the page, the width and the measurement.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { type Cli, USAGE, UsageError, parseArgs, validateArgs } from "./args.ts";
import { readFloorConfig } from "./config.ts";
import { runFloor } from "./floor.ts";
import { readTokenColours } from "./tokens.ts";
import { type FloorTarget, type Finding, type PageReport, type TextAnchor } from "./types.ts";

/** Every `.html` below a folder, as file URLs, labelled by the path a reader recognises. */
function pagesIn(directory: string): FloorTarget[] {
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
  return files.sort().map((file) => ({
    label: relative(root, file).split("\\").join("/"),
    url: pathToFileURL(file).href,
  }));
}

function routesOf(cli: Cli): FloorTarget[] {
  const base = cli.base ?? "";
  const routes = cli.routes.length > 0 ? cli.routes : ["/"];
  return routes.map((route) => ({ label: route, url: new URL(route, base).href }));
}

function isWarning(finding: Finding): boolean {
  return finding.severity === "warning";
}

function printPage(report: PageReport, quiet: boolean): void {
  const warnings = report.findings.filter(isWarning).length;
  const state = report.findings.length === 0 ? "ok  " : report.findings.length === warnings ? "warn" : "FAIL";
  if (!quiet) process.stdout.write(`${state} ${report.page} @${report.width}px\n`);
  for (const finding of report.findings) {
    const mark = isWarning(finding) ? "warning · " : "";
    process.stdout.write(`     ${mark}${finding.check} · ${finding.page} @${finding.width}px · ${finding.message}\n`);
  }
}

/** How many text runs moved between two runs, by the anchors the JSON carries. */
function compareAnchors(baseline: unknown, current: readonly PageReport[]): string[] {
  const remembered = (baseline as { pages?: { page: string; width: number; measurements?: { anchors?: TextAnchor[] } }[] }).pages;
  if (!Array.isArray(remembered)) return ["baseline: the file carries no pages; nothing to compare"];
  const lines: string[] = [];
  for (const report of current) {
    const before = remembered.find((entry) => entry.page === report.page && entry.width === report.width);
    if (!before?.measurements?.anchors) continue;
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
    lines.push(`baseline · ${report.page} @${report.width}px · ${moved} of ${total} text runs moved (${gone} gone, ${created} new)`);
  }
  return lines;
}

async function main(): Promise<number> {
  const cli = parseArgs(process.argv.slice(2));
  if (cli.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  let storageState: string | null = null;
  const config = await readFloorConfig(process.cwd());
  if (config !== null) {
    if (config.base !== undefined && cli.base === null && cli.dir === null) cli.base = config.base;
    if (config.routes !== undefined && cli.routes.length === 0 && cli.dir === null) cli.routes = config.routes;
    if (config.widths !== undefined && !cli.widthsGiven) cli.widths = config.widths;
    if (config.storageState !== undefined) storageState = config.storageState;
  }
  validateArgs(cli);
  const targets = cli.dir === null ? routesOf(cli) : pagesIn(cli.dir);
  const result = await runFloor({
    targets,
    widths: cli.widths,
    checks: cli.checks,
    contrastLevel: cli.level,
    tokens: cli.tokens === null ? null : readTokenColours(cli.tokens),
    storageState,
    onPage: (report) => printPage(report, cli.quiet),
  });

  if (cli.json !== null) {
    writeFileSync(cli.json, `${JSON.stringify({ pages: result.pages, findings: result.findings }, null, 2)}\n`);
    if (!cli.quiet) process.stdout.write(`\nwritten: ${cli.json}\n`);
  }
  if (cli.baseline !== null) {
    const baseline = JSON.parse(readFileSync(cli.baseline, "utf8")) as unknown;
    for (const line of compareAnchors(baseline, result.pages)) process.stdout.write(`${line}\n`);
  }

  const measured = result.pages.length;
  const problems = result.findings.filter((finding) => !isWarning(finding));
  const warnings = result.findings.length - problems.length;
  if (problems.length > 0) {
    process.stderr.write(`\nweb-floor: ${problems.length} problem(s) across ${measured} page measurement(s). Fix the page; there is no waiver.\n`);
    return 1;
  }
  const warningNote = warnings === 0 ? "" : `, ${warnings} warning(s) to confirm`;
  process.stdout.write(`\nweb-floor: ${measured} page measurement(s), 0 problems${warningNote}.\n`);
  return 0;
}

/** A refusal the reader can act on: the message, then the page that lists the flags. */
function refuse(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(error instanceof UsageError ? `web-floor: ${message}\n\n${USAGE}\n` : `web-floor: ${message}\n`);
  process.exit(2);
}

try {
  process.exit(await main());
} catch (error) {
  refuse(error);
}
