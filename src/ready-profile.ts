// The ready profile a website keeps in its repository: the 15 points of the website
// standard, what the site declares it uses, what it does not need and why, and the dates
// of the proofs a request cannot see. Read before anything is requested, so every
// malformed profile is a usage error rather than a point somebody has to re-check.

import { readFileSync } from "node:fs";

/** The 15 points, in the order the standard lists them. */
export const POINTS = [
  { id: "errors", title: "Errors and speed" },
  { id: "logs", title: "Server logs" },
  { id: "watched", title: "Watched" },
  { id: "visits", title: "Visits" },
  { id: "search", title: "Google and Bing" },
  { id: "aiAnswers", title: "AI answers" },
  { id: "agents", title: "Agents (axi.md)" },
  { id: "headers", title: "Security headers" },
  { id: "accessibility", title: "Accessibility" },
  { id: "privacy", title: "Privacy text" },
  { id: "cookies", title: "Cookies and outside content" },
  { id: "backup", title: "Backup" },
  { id: "version", title: "Newest version live" },
  { id: "checks", title: "Checks first" },
  { id: "steps", title: "Written steps" },
] as const;

export type PointId = (typeof POINTS)[number]["id"];

export const POINT_IDS: readonly PointId[] = POINTS.map((point) => point.id);

/**
 * works: seen by the check or a dated proof. off: built, not switched on or not published.
 * missing: not there, or without what the point names. not-needed: the profile says why.
 * not-proven: there or claimed, but could not be seen working.
 */
export type PointStatus = "works" | "off" | "missing" | "not-needed" | "not-proven";

/** Provider roles the profile may declare. */
export const PROVIDER_ROLES = ["errors", "logs", "watched", "visits"] as const;

export type ProviderRole = (typeof PROVIDER_ROLES)[number];

/** Proofs a request cannot see; each is a calendar date in the profile. */
export const PROOF_NAMES = ["errors", "logs", "watched", "visits", "accessibility", "agents", "checks", "restore"] as const;

export type ProofName = (typeof PROOF_NAMES)[number];

/** Points the standard lets a site mark not needed, with its reason. */
export const NOT_NEEDABLE_POINTS: readonly PointId[] = ["errors", "logs", "visits", "search", "aiAnswers", "agents", "cookies", "backup"];

export const DEFAULT_STEPS_HEADINGS = ["Publish", "Go back", "Repair", "Who is told"] as const;

export interface Provider {
  readonly name: string;
  readonly region?: string;
  /** Text the live page must contain to declare the provider; the provider's name when absent. */
  readonly marker?: string;
}

export interface VersionLocator {
  readonly url: string;
  readonly field?: string;
}

export interface StepsGuide {
  readonly file: string;
  readonly headings: readonly string[];
}

export interface ReadyProfile {
  readonly site?: string;
  readonly owner?: string;
  readonly providers: Partial<Record<ProviderRole, Provider>>;
  readonly notNeeded: Partial<Record<PointId, string>>;
  readonly proofs: Partial<Record<ProofName, string>>;
  readonly privacy?: string;
  readonly version?: VersionLocator;
  readonly steps?: StepsGuide;
}

/** A refusal the caller prints as `error:`, `code:` and `help[]` and exits 2 for. */
export class ReadyFailure extends Error {
  readonly code: string;
  readonly field: string | undefined;
  readonly hint: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, hint: string, field?: string) {
    super(message);
    this.code = code;
    this.hint = hint;
    this.field = field;
    this.retryable = code === "NO_RESPONSE";
  }
}

const PROFILE_KEYS = new Set(["site", "owner", "providers", "notNeeded", "proofs", "privacy", "version", "steps"]);
const PROVIDER_KEYS = new Set(["name", "region", "marker"]);
const VERSION_KEYS = new Set(["url", "field"]);
const STEPS_KEYS = new Set(["file", "headings"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/** A real calendar date written YYYY-MM-DD; a well-formed day such as 2026-02-30 is refused. */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function readProvider(file: string, field: string, value: unknown): Provider {
  const refuse = (detail: string): never => {
    throw new ReadyFailure("INVALID_PROFILE", `${file}: ${field} ${detail}`, "Run `web-quality ready --help` for the profile shape", field);
  };
  if (isText(value)) return { name: value.trim() };
  if (!isRecord(value)) return refuse("must be a provider name or an object with a name");
  for (const key of Object.keys(value)) {
    if (!PROVIDER_KEYS.has(key)) refuse(`has an unknown key "${key}"`);
  }
  if (!isText(value["name"])) return refuse("needs a non-empty name");
  const provider: { name: string; region?: string; marker?: string } = { name: value["name"].trim() };
  if (value["region"] !== undefined) {
    if (!isText(value["region"])) return refuse("has a region that is not text");
    provider.region = value["region"].trim();
  }
  if (value["marker"] !== undefined) {
    if (!isText(value["marker"])) return refuse("has a marker that is not text");
    provider.marker = value["marker"].trim();
  }
  return provider;
}

function readStringList(file: string, field: string, value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || !value.every(isText)) {
    throw new ReadyFailure("INVALID_PROFILE", `${file}: ${field} must be a non-empty list of headings`, "Run `web-quality ready --help` for the profile shape", field);
  }
  return value.map((item) => item.trim());
}

/** Reads and validates the profile, refusing an unknown key, a bad date or a contradiction. */
export function readProfile(file: string): ReadyProfile {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new ReadyFailure("PROFILE_MISSING", `cannot read the profile ${file}`, "Add website-ready.json to the site's repository, or pass --profile <file>");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ReadyFailure("INVALID_PROFILE", `${file}: not valid JSON (${reason})`, "Run `web-quality ready --help` for the profile shape");
  }
  if (!isRecord(parsed)) {
    throw new ReadyFailure("INVALID_PROFILE", `${file}: the profile must be a JSON object`, "Run `web-quality ready --help` for the profile shape");
  }
  const fail: (field: string, message: string) => never = (field, message) => {
    throw new ReadyFailure("INVALID_PROFILE", `${file}: ${message}`, "Run `web-quality ready --help` for the profile shape", field);
  };
  for (const key of Object.keys(parsed)) {
    if (!PROFILE_KEYS.has(key)) fail(key, `the profile has an unknown key "${key}"`);
  }

  const providers: Partial<Record<ProviderRole, Provider>> = {};
  if (parsed["providers"] !== undefined) {
    if (!isRecord(parsed["providers"])) fail("providers", "providers must be an object keyed by errors, logs, watched or visits");
    for (const [role, value] of Object.entries(parsed["providers"] as Record<string, unknown>)) {
      if (!(PROVIDER_ROLES as readonly string[]).includes(role)) {
        fail(`providers.${role}`, `unknown provider role "${role}"; known roles: ${PROVIDER_ROLES.join(", ")}`);
      }
      providers[role as ProviderRole] = readProvider(file, `providers.${role}`, value);
    }
  }

  const notNeeded: Partial<Record<PointId, string>> = {};
  if (parsed["notNeeded"] !== undefined) {
    if (!isRecord(parsed["notNeeded"])) fail("notNeeded", "notNeeded must be an object mapping a point id to its reason");
    for (const [id, reason] of Object.entries(parsed["notNeeded"] as Record<string, unknown>)) {
      if (!POINT_IDS.includes(id as PointId)) fail(`notNeeded.${id}`, `unknown point "${id}"; the points are ${POINT_IDS.join(", ")}`);
      if (!NOT_NEEDABLE_POINTS.includes(id as PointId)) fail(`notNeeded.${id}`, `the ${id} point is never not needed`);
      if (!isText(reason)) fail(`notNeeded.${id}`, "a point marked not needed needs its reason as a non-empty string");
      notNeeded[id as PointId] = (reason as string).trim();
    }
  }

  const proofs: Partial<Record<ProofName, string>> = {};
  if (parsed["proofs"] !== undefined) {
    if (!isRecord(parsed["proofs"])) fail("proofs", "proofs must be an object mapping a proof to a YYYY-MM-DD date");
    for (const [name, date] of Object.entries(parsed["proofs"] as Record<string, unknown>)) {
      if (!(PROOF_NAMES as readonly string[]).includes(name)) {
        fail(`proofs.${name}`, `unknown proof "${name}"; known proofs: ${PROOF_NAMES.join(", ")}`);
      }
      if (typeof date !== "string" || !isCalendarDate(date)) {
        fail(`proofs.${name}`, `proofs.${name} must be a real date written YYYY-MM-DD, got ${JSON.stringify(date)}`);
      }
      proofs[name as ProofName] = date as string;
    }
  }

  let privacy: string | undefined;
  if (parsed["privacy"] !== undefined) {
    if (!isText(parsed["privacy"])) fail("privacy", "privacy must be the privacy page path, such as /privacy");
    privacy = (parsed["privacy"] as string).trim();
  }

  let version: VersionLocator | undefined;
  const rawVersion = parsed["version"];
  if (rawVersion !== undefined) {
    if (!isRecord(rawVersion)) fail("version", "version must be an object with a url and an optional json field");
    for (const key of Object.keys(rawVersion)) {
      if (!VERSION_KEYS.has(key)) fail(`version.${key}`, `version has an unknown key "${key}"`);
    }
    if (!isText(rawVersion["url"])) fail("version.url", "version.url must be a path or an absolute http(s) URL");
    const field = rawVersion["field"];
    if (field !== undefined && !isText(field)) fail("version.field", "version.field must be the JSON field that holds the version");
    version = { url: (rawVersion["url"] as string).trim(), ...(field === undefined ? {} : { field: (field as string).trim() }) };
  }

  let steps: StepsGuide | undefined;
  const rawSteps = parsed["steps"];
  if (rawSteps !== undefined) {
    if (!isRecord(rawSteps)) fail("steps", "steps must be an object with the runbook file");
    for (const key of Object.keys(rawSteps)) {
      if (!STEPS_KEYS.has(key)) fail(`steps.${key}`, `steps has an unknown key "${key}"`);
    }
    if (!isText(rawSteps["file"])) fail("steps.file", "steps.file must name a file inside the repository");
    const file = (rawSteps["file"] as string).trim();
    if (file.startsWith("/") || /^[a-zA-Z]:/.test(file)) fail("steps.file", "steps.file must be relative to the repository, not an absolute path");
    const headings = rawSteps["headings"] === undefined ? [...DEFAULT_STEPS_HEADINGS] : readStringList(file, "steps.headings", rawSteps["headings"]);
    steps = { file, headings };
  }

  for (const [key, value] of [["site", parsed["site"]], ["owner", parsed["owner"]]] as const) {
    if (value !== undefined && !isText(value)) fail(key, `${key} must be non-empty text`);
  }

  for (const role of ["errors", "logs", "visits"] as const) {
    if (notNeeded[role] !== undefined && providers[role] !== undefined) {
      fail(`notNeeded.${role}`, `notNeeded.${role} and providers.${role} contradict each other`);
    }
  }
  if (notNeeded.agents !== undefined && proofs.agents !== undefined) fail("notNeeded.agents", "notNeeded.agents and proofs.agents contradict each other");
  if (notNeeded.backup !== undefined && proofs.restore !== undefined) fail("notNeeded.backup", "notNeeded.backup and proofs.restore contradict each other");

  return {
    providers,
    notNeeded,
    proofs,
    ...(isText(parsed["site"]) ? { site: (parsed["site"] as string).trim() } : {}),
    ...(isText(parsed["owner"]) ? { owner: (parsed["owner"] as string).trim() } : {}),
    ...(privacy === undefined ? {} : { privacy }),
    ...(version === undefined ? {} : { version }),
    ...(steps === undefined ? {} : { steps }),
  };
}
