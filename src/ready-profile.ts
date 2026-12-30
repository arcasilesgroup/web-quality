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

export const COOKIE_STORAGE_TYPES = ["cookie", "localStorage", "sessionStorage", "indexedDB"] as const;

export type CookieStorageType = (typeof COOKIE_STORAGE_TYPES)[number];

/** One thing the site keeps in a visitor's browser, with who set it, why and for how long. */
export interface CookieStorageEntry {
  readonly name: string;
  readonly type: CookieStorageType;
  readonly provider: string;
  readonly purpose: string;
  readonly duration: string;
}

/** One optional purpose: asked for in the banner, allowed only after a yes. */
export interface CookiePurpose {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly provider?: string;
  readonly hosts: readonly string[];
  readonly storage: readonly CookieStorageEntry[];
}

/** A map or video of another company that loads only after a press. */
export interface CookieEmbed {
  readonly id: string;
  readonly provider: string;
  readonly kind: "map" | "video";
  readonly title: string;
  readonly src: string;
  readonly hosts: readonly string[];
}

export const COOKIE_CONTROLS = ["banner", "accept", "necessary", "configure", "save", "settings"] as const;

export type CookieControl = (typeof COOKIE_CONTROLS)[number];

/** What a site calls its banner and controls, when the check's usual words do not fit. */
export type CookieNames = Partial<Record<CookieControl, readonly string[]>>;

/** The owner's decision to keep the two main buttons unequal. */
export interface UnequalButtons {
  readonly reason: string;
  readonly date: string;
}

/** Everything the cookie point and the starter's banner read from the profile. */
export interface CookieDeclaration {
  /** A path on the site or an absolute address; absent only when the site declares it keeps nothing. */
  readonly page?: string;
  readonly names: CookieNames;
  readonly unequalButtons?: UnequalButtons;
  readonly choice: { readonly name: string; readonly months: number };
  readonly necessary: readonly CookieStorageEntry[];
  readonly necessaryHosts: readonly string[];
  readonly purposes: readonly CookiePurpose[];
  readonly embeds: readonly CookieEmbed[];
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
  readonly cookies?: CookieDeclaration;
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

const PROFILE_KEYS = new Set(["site", "owner", "providers", "notNeeded", "proofs", "privacy", "version", "steps", "cookies"]);
const PROVIDER_KEYS = new Set(["name", "region", "marker"]);
const VERSION_KEYS = new Set(["url", "field"]);
const STEPS_KEYS = new Set(["file", "headings"]);
const COOKIE_KEYS = new Set(["page", "choice", "necessary", "necessaryHosts", "purposes", "embeds", "names", "unequalButtons"]);
const UNEQUAL_KEYS = new Set(["reason", "date"]);
const CHOICE_KEYS = new Set(["name", "months"]);
const STORAGE_KEYS = new Set(["name", "type", "provider", "purpose", "duration"]);
const PURPOSE_KEYS = new Set(["id", "name", "description", "provider", "hosts", "storage"]);
const EMBED_KEYS = new Set(["id", "provider", "kind", "title", "src", "hosts"]);

/** A host pattern is an http(s) URL, with `*.example.com` allowed in the hostname. */
export function isHostPattern(value: string): boolean {
  const pattern = value.trim();
  if (pattern === "") return false;
  if (pattern.includes("://")) {
    try {
      const url = new URL(pattern.replace("*", "wildcard"));
      return /^https?:$/.test(url.protocol) && url.hostname !== "";
    } catch {
      return false;
    }
  }
  return /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(pattern.toLowerCase());
}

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

function readStorageEntry(value: unknown, field: string, fail: (field: string, message: string) => never): CookieStorageEntry {
  if (!isRecord(value)) fail(field, `${field} must be an object with name, type, provider, purpose and duration`);
  for (const key of Object.keys(value)) {
    if (!STORAGE_KEYS.has(key)) fail(`${field}.${key}`, `${field} has an unknown key "${key}"`);
  }
  for (const key of ["name", "provider", "purpose", "duration"] as const) {
    if (!isText(value[key])) fail(`${field}.${key}`, `${field}.${key} must be non-empty text`);
  }
  const type = value["type"] === undefined ? "cookie" : value["type"];
  if (typeof type !== "string" || !(COOKIE_STORAGE_TYPES as readonly string[]).includes(type)) {
    fail(`${field}.type`, `${field}.type must be one of ${COOKIE_STORAGE_TYPES.join(", ")}`);
  }
  return {
    name: (value["name"] as string).trim(),
    type: type as CookieStorageType,
    provider: (value["provider"] as string).trim(),
    purpose: (value["purpose"] as string).trim(),
    duration: (value["duration"] as string).trim(),
  };
}

function readStorageList(value: unknown, field: string, fail: (field: string, message: string) => never): CookieStorageEntry[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail(field, `${field} must be a list of storage entries`);
  return value.map((entry, index) => readStorageEntry(entry, `${field}[${index}]`, fail));
}

function readHostList(value: unknown, field: string, fail: (field: string, message: string) => never): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((host) => typeof host === "string" && isHostPattern(host))) {
    fail(field, `${field} must be a list of http(s) hosts, such as https://eu.i.posthog.com or https://*.ingest.de.sentry.io`);
  }
  return (value as string[]).map((host) => host.trim());
}

function readNames(value: unknown, fail: (field: string, message: string) => never): CookieNames {
  if (value === undefined) return {};
  if (!isRecord(value)) fail("cookies.names", "cookies.names must be an object naming the banner or its controls");
  const names: CookieNames = {};
  for (const [control, given] of Object.entries(value)) {
    const field = `cookies.names.${control}`;
    if (!(COOKIE_CONTROLS as readonly string[]).includes(control)) fail(field, `cookies.names has an unknown key "${control}"; known: ${COOKIE_CONTROLS.join(", ")}`);
    const words = Array.isArray(given) ? given : [given];
    if (words.length === 0 || !words.every(isText)) fail(field, `${field} must be text or a list of texts`);
    names[control as CookieControl] = words.map((word) => word.trim());
  }
  return names;
}

function readUnequalButtons(value: unknown, fail: (field: string, message: string) => never): UnequalButtons | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) fail("cookies.unequalButtons", "cookies.unequalButtons must be an object with reason and date");
  for (const key of Object.keys(value)) {
    if (!UNEQUAL_KEYS.has(key)) fail(`cookies.unequalButtons.${key}`, `cookies.unequalButtons has an unknown key "${key}"`);
  }
  const { reason, date } = value;
  if (!isText(reason)) fail("cookies.unequalButtons.reason", "cookies.unequalButtons.reason must say why the owner keeps the buttons unequal");
  if (typeof date !== "string" || !isCalendarDate(date)) fail("cookies.unequalButtons.date", "cookies.unequalButtons.date must be the day the owner decided, written YYYY-MM-DD");
  return { reason: reason.trim(), date };
}

function readCookies(value: unknown, fail: (field: string, message: string) => never): CookieDeclaration {
  if (!isRecord(value)) fail("cookies", "cookies must be an object declaring the cookie page, purposes and storage");
  for (const key of Object.keys(value)) {
    if (!COOKIE_KEYS.has(key)) fail(`cookies.${key}`, `cookies has an unknown key "${key}"`);
  }
  const pageHint = "cookies.page must be the cookie page: a path such as /cookies, or an http(s) address";
  let page: string | undefined;
  if (value["page"] !== undefined) {
    if (!isText(value["page"])) fail("cookies.page", pageHint);
    page = (value["page"] as string).trim();
    if (!page.startsWith("/") && !(/^https?:\/\//.test(page) && URL.canParse(page))) fail("cookies.page", pageHint);
  }

  let choiceName = "cookie_choice";
  let choiceMonths = 12;
  if (value["choice"] !== undefined) {
    const raw = value["choice"];
    if (!isRecord(raw)) fail("cookies.choice", "cookies.choice must be an object with name and months");
    for (const key of Object.keys(raw)) {
      if (!CHOICE_KEYS.has(key)) fail(`cookies.choice.${key}`, `cookies.choice has an unknown key "${key}"`);
    }
    if (raw["name"] !== undefined) {
      if (!isText(raw["name"])) fail("cookies.choice.name", "cookies.choice.name must be the cookie that remembers the choice");
      choiceName = (raw["name"] as string).trim();
    }
    if (raw["months"] !== undefined) {
      if (raw["months"] !== 12) fail("cookies.choice.months", "cookies.choice.months must be 12: the cookie standard keeps a choice for 12 months");
      choiceMonths = 12;
    }
  }

  const necessary = readStorageList(value["necessary"], "cookies.necessary", fail);
  const necessaryHosts = readHostList(value["necessaryHosts"], "cookies.necessaryHosts", fail);

  const purposes: CookiePurpose[] = [];
  const purposeIds = new Set<string>();
  if (value["purposes"] !== undefined) {
    if (!Array.isArray(value["purposes"])) fail("cookies.purposes", "cookies.purposes must be a list of optional purposes");
    (value["purposes"] as unknown[]).forEach((entry, index) => {
      const field = `cookies.purposes[${index}]`;
      if (!isRecord(entry)) fail(field, `${field} must be an object with id, name, hosts and storage`);
      for (const key of Object.keys(entry)) {
        if (!PURPOSE_KEYS.has(key)) fail(`${field}.${key}`, `${field} has an unknown key "${key}"`);
      }
      if (!isText(entry["id"])) fail(`${field}.id`, `${field}.id must be non-empty text`);
      const id = (entry["id"] as string).trim();
      if (purposeIds.has(id)) fail(`${field}.id`, `${field}.id "${id}" is used twice`);
      purposeIds.add(id);
      if (!isText(entry["name"])) fail(`${field}.name`, `${field}.name must be non-empty text`);
      if (entry["description"] !== undefined && !isText(entry["description"])) fail(`${field}.description`, `${field}.description must be text`);
      if (entry["provider"] !== undefined && !isText(entry["provider"])) fail(`${field}.provider`, `${field}.provider must be text`);
      purposes.push({
        id,
        name: (entry["name"] as string).trim(),
        ...(entry["description"] === undefined ? {} : { description: (entry["description"] as string).trim() }),
        ...(entry["provider"] === undefined ? {} : { provider: (entry["provider"] as string).trim() }),
        hosts: readHostList(entry["hosts"], `${field}.hosts`, fail),
        storage: readStorageList(entry["storage"], `${field}.storage`, fail),
      });
    });
  }

  const embeds: CookieEmbed[] = [];
  const embedIds = new Set<string>();
  if (value["embeds"] !== undefined) {
    if (!Array.isArray(value["embeds"])) fail("cookies.embeds", "cookies.embeds must be a list of outside maps and videos");
    (value["embeds"] as unknown[]).forEach((entry, index) => {
      const field = `cookies.embeds[${index}]`;
      if (!isRecord(entry)) fail(field, `${field} must be an object with id, provider, kind, title and src`);
      for (const key of Object.keys(entry)) {
        if (!EMBED_KEYS.has(key)) fail(`${field}.${key}`, `${field} has an unknown key "${key}"`);
      }
      if (!isText(entry["id"])) fail(`${field}.id`, `${field}.id must be non-empty text`);
      const id = (entry["id"] as string).trim();
      if (embedIds.has(id)) fail(`${field}.id`, `${field}.id "${id}" is used twice`);
      embedIds.add(id);
      for (const key of ["provider", "title", "src"] as const) {
        if (!isText(entry[key])) fail(`${field}.${key}`, `${field}.${key} must be non-empty text`);
      }
      const kind = entry["kind"];
      if (kind !== "map" && kind !== "video") fail(`${field}.kind`, `${field}.kind must be map or video`);
      const src = (entry["src"] as string).trim();
      let srcOrigin: string;
      try {
        const url = new URL(src);
        if (!/^https?:$/.test(url.protocol)) throw new Error("not http");
        srcOrigin = url.origin;
      } catch {
        fail(`${field}.src`, `${field}.src must be an absolute http(s) address`);
        throw new Error("unreachable");
      }
      const hosts = entry["hosts"] === undefined ? [srcOrigin] : readHostList(entry["hosts"], `${field}.hosts`, fail);
      if (hosts.length === 0) fail(`${field}.hosts`, `${field}.hosts needs at least the embed's host`);
      embeds.push({
        id,
        provider: (entry["provider"] as string).trim(),
        kind,
        title: (entry["title"] as string).trim(),
        src,
        hosts,
      });
    });
  }

  if (page === undefined && (necessary.length > 0 || purposes.length > 0 || embeds.length > 0)) {
    fail("cookies.page", `${pageHint}; only a site that declares no storage, purpose or embed may leave it out`);
  }
  const unequalButtons = readUnequalButtons(value["unequalButtons"], fail);
  return {
    ...(page === undefined ? {} : { page }),
    names: readNames(value["names"], fail),
    ...(unequalButtons === undefined ? {} : { unequalButtons }),
    choice: { name: choiceName, months: choiceMonths },
    necessary,
    necessaryHosts,
    purposes,
    embeds,
  };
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

  const cookies = parsed["cookies"] === undefined ? undefined : readCookies(parsed["cookies"], fail);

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
  if (notNeeded.cookies !== undefined && cookies !== undefined && (cookies.purposes.length > 0 || cookies.embeds.length > 0)) {
    fail("notNeeded.cookies", "notNeeded.cookies contradicts cookies.purposes or cookies.embeds: a site that declares purposes or embeds needs the cookie check");
  }

  return {
    providers,
    notNeeded,
    proofs,
    ...(isText(parsed["site"]) ? { site: (parsed["site"] as string).trim() } : {}),
    ...(isText(parsed["owner"]) ? { owner: (parsed["owner"] as string).trim() } : {}),
    ...(privacy === undefined ? {} : { privacy }),
    ...(version === undefined ? {} : { version }),
    ...(steps === undefined ? {} : { steps }),
    ...(cookies === undefined ? {} : { cookies }),
  };
}
