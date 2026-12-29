// The command line, read before anything is measured: which pages, at which widths, by
// which passes. Nothing here touches a browser or a file, so every refusal below is a
// test in `tests/args.test.ts` rather than a run somebody has to remember to try.

import { COOKIES_DESCRIPTION, COOKIES_OPTIONS, COOKIES_USAGE_LINE } from "./cookies-cli.ts";
import { READY_DESCRIPTION, READY_OPTIONS, READY_USAGE_LINE } from "./ready-cli.ts";
import { CHECKS, CHECK_SUMMARY, DEFAULT_CHECKS, DEFAULT_WIDTHS, type CheckName, type FloorTarget } from "./types.ts";
import { BINARIES, BINARY, PRODUCT_NAME } from "./version.ts";

export interface Cli {
  dir: string | null;
  base: string | null;
  routes: string[];
  widths: number[];
  /** Whether `--widths` named them, which the config is not allowed to override. */
  widthsGiven: boolean;
  checks: CheckName[];
  /** Whether `--checks` named them, which the config's design switch does not override. */
  checksGiven: boolean;
  /** Whether `--design` turned the opt-in pass on. */
  design: boolean;
  level: "aa" | "aaa";
  json: string | null;
  baseline: string | null;
  tokens: string | null;
  quiet: boolean;
  version: boolean;
  help: boolean;
  /** `--json` beside `--help` and with no path: the command tree instead of the usage page. */
  helpJson: boolean;
}

/** A refusal the caller explains to the reader and exits 2 for: never a measured defect. */
export class UsageError extends Error {}

/** One flag, as the usage page and the JSON command tree both describe it. */
interface Option {
  readonly flag: string;
  /** What the flag takes, as the usage page spells it; absent when the flag takes nothing. */
  readonly value?: string;
  /** One entry per line the usage page prints. */
  readonly helps: readonly string[];
  /** Whether it qualifies `measure <url>`, rather than naming another target or asking about the command. */
  readonly measure: boolean;
}

export const OPTIONS: readonly Option[] = [
  { flag: "--dir", value: "<folder>", helps: ["measure every .html file below this folder, served over local HTTP"], measure: false },
  { flag: "--base", value: "<url>", helps: ["measure routes of a running server (serve the BUILD, not a dev server)"], measure: false },
  { flag: "--routes", value: "<path…>", helps: ["routes to measure with --base (default: /)"], measure: true },
  { flag: "--widths", value: "<px…>", helps: [`viewport widths (default: ${DEFAULT_WIDTHS.join(" ")})`], measure: true },
  { flag: "--checks", value: "<name…>", helps: ["passes to run (default: every pass except the opt-in design pass)"], measure: true },
  { flag: "--design", helps: ["turn on the opt-in design pass, whose findings are warnings that stop no merge"], measure: true },
  { flag: "--aaa", helps: ["hold text to AAA (7:1, or 4.5:1 when large) instead of AA"], measure: true },
  { flag: "--json", value: "<path>", helps: ["every finding, and each page's pass, width and text anchors, as JSON"], measure: true },
  {
    flag: "--baseline",
    value: "<path>",
    helps: [
      "how many text runs moved since that JSON was written; fails the run only",
      "when either side's anchors were cut short by the text-run ceiling",
    ],
    measure: true,
  },
  { flag: "--tokens", value: "<path>", helps: ["a DTCG 2025.10 tokens file; every other colour on the page is a finding"], measure: true },
  { flag: "--quiet", helps: ["print only the findings and the summary"], measure: true },
  { flag: "--version", helps: ["print the product name and version"], measure: false },
  { flag: "--help", helps: ["this page; add --json, with no path, for the command tree as JSON"], measure: false },
];

const MEASURE = { usage: `${BINARY} measure <url> [options]`, description: "the one page at <url>, the shape a README shows" };

function optionLine({ flag, value, helps }: Option): string {
  const typed = value === undefined ? flag : `${flag} ${value}`;
  return `  ${typed.padEnd(20)} ${helps.join(`\n${" ".repeat(23)}`)}`;
}

export const USAGE = `${BINARY} — the web quality floor: measured defects, no opinions

  ${MEASURE.usage.padEnd(49)} ${MEASURE.description}
  ${READY_USAGE_LINE.padEnd(49)} ${READY_DESCRIPTION}
  ${COOKIES_USAGE_LINE.padEnd(49)} ${COOKIES_DESCRIPTION}
  ${BINARY} --dir <folder> [options]              every .html under <folder>
  ${BINARY} --base <url> [--routes / /about …]    served output, one route per page

Run \`web-quality ready --help\` for the ready check's flags, profile and statuses.
Run \`web-quality cookies --help\` for the cookie check's flags and exit codes.

What the page is measured against: WCAG 2.2 AA for contrast, targets and reflow; axe-core
for the rules markup can decide; zero cumulative layout shift for the load.

Options
${OPTIONS.map(optionLine).join("\n")}

Checks
${CHECKS.map((check) => `  ${check.padEnd(13)} ${CHECK_SUMMARY[check]}`).join("\n")}

A web-floor.config.* in the working directory is read on every run: its storage state always,
its base URL and routes when no target is named, its widths unless --widths is given, and its
design switch and exceptions. The design pass is off unless --design, --checks design or
design: true in the config turns it on, and --checks overrides the config's switch. Its findings
are warnings: they are printed and counted, and they stop no merge. A flag overrides only the
field it names.

Exit codes
  0  nothing to fix — a warning to confirm does not fail the run
  1  one or more problems
  2  a usage or configuration error, or a page that would not open`;

/**
 * `--help --json`: the whole command tree for a program, in the shape the other Arcasiles
 * binaries print. It is read from the table the usage page prints, so the two cannot disagree.
 */
export function renderHelpJson(version: string): string {
  const describe = ({ flag, value, helps }: Option) => ({
    name: flag,
    ...(value === undefined ? {} : { value }),
    description: helps.join(" "),
  });
  const tree = {
    product: PRODUCT_NAME,
    binaries: BINARIES,
    version,
    flags: OPTIONS.map(describe),
    commands: [
      {
        name: "measure",
        ...MEASURE,
        audience: "human",
        subcommands: [],
        flags: OPTIONS.filter((option) => option.measure).map(describe),
        note: "The same run as --base <url> --routes <url>. With no command, --dir or --base names what is measured.",
      },
      {
        name: "ready",
        usage: READY_USAGE_LINE,
        description: READY_DESCRIPTION,
        audience: "human",
        subcommands: [],
        flags: READY_OPTIONS.map((option) => ({
          name: option.flag,
          ...(option.value === undefined ? {} : { value: option.value }),
          description: option.helps.join(" "),
        })),
        note: "Reads the live site with GET requests only, and opens the page in a real browser for the cookies point when the profile declares cookies. Exit 0 ready, 1 a needed point is missing or off, 2 usage, profile or network error.",
      },
      {
        name: "cookies",
        usage: COOKIES_USAGE_LINE,
        description: COOKIES_DESCRIPTION,
        audience: "human",
        subcommands: [],
        flags: COOKIES_OPTIONS.map((option) => ({
          name: option.flag,
          ...(option.value === undefined ? {} : { value: option.value }),
          description: option.helps.join(" "),
        })),
        note: "Opens the page in a real browser with no choice, Only necessary and Accept all. Exit 0 every rule holds, 1 a rule is broken, 2 usage, profile or browser error.",
      },
    ],
  };
  return `${JSON.stringify(tree, null, 2)}\n`;
}

/**
 * `measure <url>` is the one form a reader types from a README, so it is read here as
 * exactly what it says: `--base <url> --routes <url>`, the page at that URL and no other.
 * Every other word on the line is an ordinary flag.
 */
function expandMeasure(argv: readonly string[]): readonly string[] {
  if (argv[0] !== "measure") return argv;
  const url = argv[1];
  if (url === undefined || url.startsWith("--")) throw new UsageError("measure needs a URL: measure <url>");
  return ["--base", url, "--routes", url, ...argv.slice(2)];
}

const SCALAR_FLAGS = new Set(["dir", "base", "json", "baseline", "tokens"]);
const LIST_FLAGS = new Set(["routes", "widths", "checks"]);

/** Every flag read into a `Cli`, or the `UsageError` that explains why one was refused. */
export function parseArgs(argv: readonly string[]): Cli {
  const cli: Cli = {
    dir: null,
    base: null,
    routes: [],
    widths: [...DEFAULT_WIDTHS],
    widthsGiven: false,
    checks: [...DEFAULT_CHECKS],
    checksGiven: false,
    design: false,
    level: "aa",
    json: null,
    baseline: null,
    tokens: null,
    quiet: false,
    version: false,
    help: false,
    helpJson: false,
  };
  const asksForHelp = argv.includes("--help");
  let pending: { name: string; values: string[] } | null = null;

  const apply = (flag: { name: string; values: string[] }): void => {
    if (flag.name === "json" && flag.values.length === 0 && asksForHelp) {
      cli.helpJson = true;
      return;
    }
    if (flag.values.length === 0) throw new UsageError(`--${flag.name} needs a value`);
    if (flag.name === "routes") cli.routes = flag.values;
    else if (flag.name === "widths") {
      cli.widths = flag.values.map(Number);
      cli.widthsGiven = true;
    } else if (flag.name === "checks") {
      cli.checks = flag.values as CheckName[];
      cli.checksGiven = true;
    } else if (flag.name === "dir") cli.dir = flag.values[0] ?? null;
    else if (flag.name === "base") cli.base = flag.values[0] ?? null;
    else if (flag.name === "json") cli.json = flag.values[0] ?? null;
    else if (flag.name === "baseline") cli.baseline = flag.values[0] ?? null;
    else if (flag.name === "tokens") cli.tokens = flag.values[0] ?? null;
  };

  for (const argument of expandMeasure(argv)) {
    if (argument.startsWith("--")) {
      if (pending !== null) apply(pending);
      pending = null;
      const name = argument.slice(2);
      if (name === "aaa") cli.level = "aaa";
      else if (name === "design") cli.design = true;
      else if (name === "help") cli.help = true;
      else if (name === "version") cli.version = true;
      else if (name === "quiet") cli.quiet = true;
      else if (SCALAR_FLAGS.has(name) || LIST_FLAGS.has(name)) pending = { name, values: [] };
      else throw new UsageError(`unknown flag --${name}`);
      continue;
    }
    if (pending === null) throw new UsageError(`stray argument "${argument}"`);
    pending.values.push(argument);
    if (SCALAR_FLAGS.has(pending.name)) {
      apply(pending);
      pending = null;
    }
  }
  if (pending !== null) apply(pending);
  // Turning the pass on adds it to the passes that run; it takes no pass away.
  if (cli.design && !cli.checks.includes("design")) cli.checks = [...cli.checks, "design"];
  return cli;
}

/** The lines the flags have to agree on before a browser opens. */
export function validateArgs(cli: Cli): void {
  if (cli.dir === null && cli.base === null) throw new UsageError("pass --dir <folder> or --base <url>");
  if (cli.dir !== null && cli.base !== null) {
    throw new UsageError("--dir and --base are two ways to say the same thing; pick one");
  }
  if (cli.widths.some((width) => !Number.isFinite(width) || width < 1)) {
    throw new UsageError("--widths takes positive numbers");
  }
  const unknown = cli.checks.filter((check) => !CHECKS.includes(check));
  if (unknown.length > 0) throw new UsageError(`unknown check(s): ${unknown.join(", ")}. Known: ${CHECKS.join(", ")}`);
  if (cli.base !== null && !isHttpUrl(cli.base)) {
    throw new UsageError(`--base must be an absolute http(s) URL, got "${cli.base}"`);
  }
}

/** An absolute URL a browser can open over http or https, and nothing else. */
export function isHttpUrl(value: string): boolean {
  try {
    return /^https?:$/.test(new URL(value).protocol);
  } catch {
    return false;
  }
}

/** The pages a served run opens: each route resolved against the base, `/` when none is named. */
export function routesOf(cli: Cli): FloorTarget[] {
  const base = cli.base ?? "";
  const routes = cli.routes.length > 0 ? cli.routes : ["/"];
  return routes.map((route) => ({ label: route, url: new URL(route, base).href }));
}
