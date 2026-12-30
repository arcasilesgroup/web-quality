// The `cookies` command line: one address, the site's profile, and the real-browser
// cookie check in compact rows or JSON. Exit 0 when every rule holds, 1 when a rule is
// broken, 2 for a usage, profile or browser error. It sends no form and changes nothing.

import { join, resolve } from "node:path";
import { type CookieCheckReport, checkCookies, cookieSummary } from "./cookies.ts";
import { ReadyFailure, readProfile } from "./ready-profile.ts";

export const COOKIES_USAGE_LINE = "web-quality cookies <address> [options]";
export const COOKIES_DESCRIPTION = "check a site's cookie banner, storage and outside content in a real browser";

export interface CookiesCliFlag {
  readonly flag: string;
  readonly value?: string;
  readonly helps: readonly string[];
}

export const COOKIES_OPTIONS: readonly CookiesCliFlag[] = [
  { flag: "--profile", value: "<file>", helps: ["the site's ready profile (default: website-ready.json in --repo)"] },
  { flag: "--repo", value: "<folder>", helps: ["the site's repository (default: .)"] },
  { flag: "--no-press", helps: ["open the page with no choice only: press nothing on the site"] },
  { flag: "--json", helps: ["print the report as JSON instead of compact rows"] },
  { flag: "--quiet", helps: ["print only the summary and the findings"] },
  { flag: "--help", helps: ["this page; add --json for the command entry as JSON"] },
];

export const COOKIES_USAGE = `${COOKIES_USAGE_LINE} — ${COOKIES_DESCRIPTION}

  Opens the page in the pinned Chromium with no choice, after Only necessary and after
  Accept all. Records what the browser stores and contacts, measures the two main
  buttons, and checks that no purpose arrives ticked and the cookie page lists what the
  profile declares. It sends no form and changes nothing. From the first press on, every
  connection to another origin is refused, so no visit is counted. It opens the home page and
  the cookie page only, and watches the home page for at least 3 seconds.

Options
${COOKIES_OPTIONS.map((option) => {
  const typed = option.value === undefined ? option.flag : `${option.flag} ${option.value}`;
  return `  ${typed.padEnd(20)} ${option.helps.join(`\n${" ".repeat(23)}`)}`;
}).join("\n")}

The profile's cookies section declares:
  page                  the cookie page: a path or an address; may be left out when the
                        site declares no storage, purpose or embed
  choice                { name, months: 12 } of the record of the choice; its storage type
                        is the one declared for that name, cookie when none is
  necessary             storage kept without a choice: name, type, provider, purpose, duration
  necessaryHosts        hosts contacted without a choice
  purposes              optional purposes: id, name, hosts, storage
  embeds                maps and videos that load only on a press
  names                 the site's own words: banner, accept, necessary, configure, save,
                        settings (text or a list)
  unequalButtons        { reason, date } of the owner's decision to keep them unequal

Exit codes
  0  every cookie rule holds
  1  a rule is broken
  2  usage, profile or browser error`;

const COOKIES_HELP_JSON = {
  product: "Arcasiles Web Quality",
  binaries: ["web-quality", "web-floor"],
  command: {
    name: "cookies",
    usage: COOKIES_USAGE_LINE,
    description: COOKIES_DESCRIPTION,
    audience: "human",
    flags: COOKIES_OPTIONS.map((option) => ({
      name: option.flag,
      ...(option.value === undefined ? {} : { value: option.value }),
      description: option.helps.join(" "),
    })),
  },
};

interface CookiesArgs {
  readonly address: string;
  readonly profile: string | null;
  readonly repo: string;
  readonly json: boolean;
  readonly quiet: boolean;
  readonly press: boolean;
}

function errorLines(error: ReadyFailure): string {
  return [
    `error: ${error.message}`,
    `code: ${error.code}`,
    ...(error.field === undefined ? [] : [`field: ${error.field}`]),
    "help[1]:",
    `  ${error.hint}`,
  ].join("\n");
}

function errorJson(error: ReadyFailure): string {
  return JSON.stringify(
    {
      error: {
        code: error.code,
        message: error.message,
        ...(error.field === undefined ? {} : { field: error.field }),
        hint: error.hint,
        retryable: error.retryable,
      },
    },
    null,
    2,
  );
}

function parseSiteAddress(address: string): URL | null {
  try {
    const url = new URL(address);
    return /^https?:$/.test(url.protocol) && url.pathname === "/" && url.search === "" && url.hash === "" ? url : null;
  } catch {
    return null;
  }
}

export function parseCookiesArgs(argv: readonly string[]): CookiesArgs {
  const hint = "Run `web-quality cookies --help` for flags and exit codes";
  let address: string | null = null;
  let profile: string | null = null;
  let repo = ".";
  let json = false;
  let quiet = false;
  let press = true;
  const needValue = (flag: string, value: string | undefined): string => {
    if (value === undefined || value.startsWith("-")) throw new ReadyFailure("MISSING_ARGUMENT", `${flag} needs a value`, hint);
    return value;
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? "";
    if (argument === "--json") json = true;
    else if (argument === "--quiet") quiet = true;
    else if (argument === "--no-press") press = false;
    else if (argument === "--profile") profile = needValue(argument, argv[(index += 1)]);
    else if (argument === "--repo") repo = needValue(argument, argv[(index += 1)]);
    else if (argument.startsWith("-")) throw new ReadyFailure("UNKNOWN_FLAG", `unknown flag ${argument}`, hint);
    else if (address !== null) throw new ReadyFailure("INVALID_ARGUMENT", `unexpected argument ${argument}`, hint);
    else address = argument;
  }
  if (address === null) throw new ReadyFailure("MISSING_ARGUMENT", "an address is required", "Run `web-quality cookies <address>` to check a site");
  const siteUrl = parseSiteAddress(address);
  if (siteUrl === null) {
    let hint = "Run `web-quality cookies <address>` with the site's origin, such as https://example.com/";
    try {
      hint = `Run \`web-quality cookies ${new URL(address).origin}/\``;
    } catch {
      // Leave the generic hint when the text is not a URL at all.
    }
    throw new ReadyFailure(
      "INVALID_ARGUMENT",
      `the address must be the site's origin without a path, query or hash: ${address}`,
      hint,
    );
  }
  return { address: `${siteUrl.origin}/`, profile, repo, json, quiet, press };
}

export interface CookiesIo {
  readonly out: (text: string) => void;
}

const cell = (text: string): string => (/[,"\n]/.test(text) ? JSON.stringify(text) : text);

const clean = (state: boolean | null): string => (state === null ? "not opened" : String(state));

function findingRows(title: string, findings: CookieCheckReport["findings"]): string[] {
  return [`${title}[${findings.length}]{rule,state,message}:`, ...findings.map((finding) => `  ${finding.rule},${finding.state},${cell(finding.message)}`)];
}

export function renderCookiesText(report: CookieCheckReport, options: { readonly quiet?: boolean } = {}): string {
  const full = options.quiet !== true;
  const lines = [
    `target: ${report.target}`,
    `ok: ${report.ok}`,
    ...(full
      ? [
          `pages[${report.pages.length}]: ${report.pages.join(",")}`,
          "states[3]{state,clean}:",
          `  no-choice,${clean(report.states.noChoice)}`,
          `  necessary,${clean(report.states.necessary)}`,
          `  all,${clean(report.states.all)}`,
        ]
      : []),
    ...(report.findings.length === 0 ? ["findings: 0"] : findingRows("findings", report.findings)),
    ...(report.accepted.length === 0 ? [] : findingRows("accepted", report.accepted)),
    ...(full && report.notes.length > 0 ? [`notes[${report.notes.length}]:`, ...report.notes.map((note) => `  ${note}`)] : []),
    `summary: ${cookieSummary(report)}`,
    "help[2]:",
    `  Run \`web-quality cookies ${report.target} --json\` for the report as JSON`,
    "  Fix every finding, then run the check again",
  ];
  return lines.join("\n");
}

/** Runs `cookies`, writes the report or refusal, and returns the exit code. */
export async function runCookies(argv: readonly string[], io: CookiesIo = { out: (text) => process.stdout.write(text) }): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    io.out(`${argv.includes("--json") ? `${JSON.stringify(COOKIES_HELP_JSON, null, 2)}\n` : `${COOKIES_USAGE}\n`}`);
    return 0;
  }
  const wantsJson = argv.includes("--json");
  try {
    const args = parseCookiesArgs(argv);
    const repoDir = resolve(args.repo);
    const profilePath = args.profile === null ? join(repoDir, "website-ready.json") : resolve(args.profile);
    const profile = readProfile(profilePath);
    const report = await checkCookies({ address: args.address, profile, press: args.press });
    if (args.json) io.out(`${JSON.stringify(report, null, 2)}\n`);
    else io.out(`${renderCookiesText(report, { quiet: args.quiet })}\n`);
    return report.ok ? 0 : 1;
  } catch (error) {
    if (!(error instanceof ReadyFailure)) throw error;
    io.out(`${wantsJson ? `${errorJson(error)}\n` : `${errorLines(error)}\n`}`);
    return 2;
  }
}
