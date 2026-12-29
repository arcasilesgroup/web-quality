// The `ready` command line: one address, an optional profile and repository, and the
// report in compact rows or JSON. Refusals follow the AXI shape: `error:`, `code:` and
// `help[]` on stdout, exit 2 for a line or profile it cannot use.

import { join, resolve } from "node:path";
import { checkReady, renderReadyText } from "./ready.ts";
import { POINTS, ReadyFailure, readProfile } from "./ready-profile.ts";

export const READY_USAGE_LINE = "web-quality ready <address> [options]";

export const READY_DESCRIPTION = "check a live site against the 15-point website standard; the cookies point opens the page in a real browser";

export interface ReadyCliFlag {
  readonly flag: string;
  readonly value?: string;
  readonly helps: readonly string[];
}

export const READY_OPTIONS: readonly ReadyCliFlag[] = [
  { flag: "--profile", value: "<file>", helps: ["the site's ready profile (default: website-ready.json in --repo)"] },
  { flag: "--repo", value: "<folder>", helps: ["the site's repository, checked out on main (default: .)"] },
  { flag: "--json", helps: ["print the report as JSON instead of compact rows"] },
  { flag: "--quiet", helps: ["print only the summary and the points that are not works or not needed"] },
  { flag: "--help", helps: ["this page; add --json for the command entry as JSON"] },
];

export const READY_USAGE = `${READY_USAGE_LINE} — ${READY_DESCRIPTION}

  Reads the live site with GET requests only, plus the profile file in its repository,
  and opens the page in the pinned Chromium for the cookies point when the profile
  declares cookies. It sends no form and changes nothing.

Points (${POINTS.length})
${POINTS.map((point, index) => `  ${String(index + 1).padStart(2)}  ${point.id.padEnd(13)} ${point.title}`).join("\n")}

Options
${READY_OPTIONS.map((option) => {
  const typed = option.value === undefined ? option.flag : `${option.flag} ${option.value}`;
  return `  ${typed.padEnd(20)} ${option.helps.join(`\n${" ".repeat(23)}`)}`;
}).join("\n")}

The profile (website-ready.json) is a small JSON object in the site's repository:
  site, owner           names the privacy text and the report must show
  providers             errors, logs, watched, visits: a name or { name, region, marker }
  notNeeded             point id -> reason the site does not need it
  proofs                errors, logs, watched, visits, accessibility, agents, checks,
                        restore -> a real YYYY-MM-DD date of a proof a request cannot see
  privacy               the privacy page path, such as /privacy
  version               { url, field } of the version file compared with main
  steps                 { file, headings } of the written runbook; headings default to
                        Publish, Go back, Repair, Who is told
  cookies               { page, choice, necessary, necessaryHosts, purposes, embeds }:
                        what the cookie banner and its real-browser check read

Statuses: works, off, missing, not-needed, not-proven. The cookies point opens the
page in a real browser when the profile declares its cookies section; a site that
needs no banner marks cookies not-needed with its reason. A point the profile only
claims, with no dated proof, is never works.

Exit codes
  0  ready: no needed point is missing or off
  1  a needed point is missing or off
  2  usage, profile or network error`;

const READY_HELP_JSON = {
  product: "Arcasiles Web Quality",
  binaries: ["web-quality", "web-floor"],
  command: {
    name: "ready",
    usage: READY_USAGE_LINE,
    description: READY_DESCRIPTION,
    audience: "human",
    flags: READY_OPTIONS.map((option) => ({
      name: option.flag,
      ...(option.value === undefined ? {} : { value: option.value }),
      description: option.helps.join(" "),
    })),
    points: POINTS.map((point) => point.id),
  },
};

interface ReadyArgs {
  readonly address: string;
  readonly profile: string | null;
  readonly repo: string;
  readonly json: boolean;
  readonly quiet: boolean;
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
    return /^https?:$/.test(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

export function parseReadyArgs(argv: readonly string[]): ReadyArgs {
  const hint = "Run `web-quality ready --help` for flags and exit codes";
  let address: string | null = null;
  let profile: string | null = null;
  let repo = ".";
  let json = false;
  let quiet = false;
  const needValue = (flag: string, value: string | undefined): string => {
    if (value === undefined || value.startsWith("-")) throw new ReadyFailure("MISSING_ARGUMENT", `${flag} needs a value`, hint);
    return value;
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? "";
    if (argument === "--json") json = true;
    else if (argument === "--quiet") quiet = true;
    else if (argument === "--profile") profile = needValue(argument, argv[(index += 1)]);
    else if (argument === "--repo") repo = needValue(argument, argv[(index += 1)]);
    else if (argument.startsWith("-")) throw new ReadyFailure("UNKNOWN_FLAG", `unknown flag ${argument}`, hint);
    else if (address !== null) throw new ReadyFailure("INVALID_ARGUMENT", `unexpected argument ${argument}`, hint);
    else address = argument;
  }
  if (address === null) throw new ReadyFailure("MISSING_ARGUMENT", "an address is required", "Run `web-quality ready <address>` to check a site");
  const siteUrl = parseSiteAddress(address);
  if (siteUrl === null) throw new ReadyFailure("INVALID_ARGUMENT", `not an http(s) address: ${address}`, hint);
  if (siteUrl.pathname !== "/" || siteUrl.search !== "" || siteUrl.hash !== "") {
    throw new ReadyFailure(
      "INVALID_ARGUMENT",
      `the address must be the site's origin without a path, query or hash: ${address}`,
      `Run \`web-quality ready ${siteUrl.origin}/\``,
    );
  }
  return { address: `${siteUrl.origin}/`, profile, repo, json, quiet };
}

export interface ReadyIo {
  readonly out: (text: string) => void;
}

/** Runs `ready`, writes the report or refusal, and returns the exit code. */
export async function runReady(argv: readonly string[], io: ReadyIo = { out: (text) => process.stdout.write(text) }): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    io.out(`${argv.includes("--json") ? `${JSON.stringify(READY_HELP_JSON, null, 2)}\n` : `${READY_USAGE}\n`}`);
    return 0;
  }
  const wantsJson = argv.includes("--json");
  try {
    const args = parseReadyArgs(argv);
    const repoDir = resolve(args.repo);
    const profilePath = args.profile === null ? join(repoDir, "website-ready.json") : resolve(args.profile);
    const profile = readProfile(profilePath);
    const report = await checkReady({ address: args.address, profile, repoDir });
    if (args.json) io.out(`${JSON.stringify(report, null, 2)}\n`);
    else io.out(`${renderReadyText(report, { quiet: args.quiet })}\n`);
    return report.ready ? 0 : 1;
  } catch (error) {
    if (!(error instanceof ReadyFailure)) throw error;
    io.out(`${`${wantsJson ? errorJson(error) : errorLines(error)}\n`}`);
    return 2;
  }
}
