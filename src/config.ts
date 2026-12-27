// Layer 3 declares what this project measures: `web-floor.config.*` carries the base URL,
// the route list, the widths, the optional storage state of a signed-in session, and the
// opt-in design pass with its allowed places, and nothing else. The engine reads it when the
// command line names no target, and a flag always wins over it.

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isHttpUrl } from "./args.ts";
import { CHECKS, DESIGN_RULES, type DesignException, type DesignRule } from "./types.ts";

export interface FloorConfig {
  readonly base?: string;
  readonly routes?: string[];
  readonly widths?: number[];
  /** The project's own Playwright storage state, holding session cookies; never credentials. */
  readonly storageState?: string;
  /** Whether the opt-in design pass runs; absent means off. */
  readonly design?: boolean;
  /** Allowed places of the design pass: the check, the place and a reason for each. */
  readonly exceptions?: DesignException[];
}

const CONFIG_NAMES = ["web-floor.config.json", "web-floor.config.js", "web-floor.config.mjs", "web-floor.config.ts"];

const DECLARED_KEYS = ["base", "routes", "widths", "storageState", "design", "exceptions"] as const;

const EXCEPTION_KEYS = ["check", "place", "reason"] as const;

const lettersOf = (key: string): string => key.toLowerCase().replace(/[^a-z]/g, "");

/** How many single-letter edits turn one key into the other. */
function editsApart(first: string, second: string): number {
  let previous = Array.from({ length: second.length + 1 }, (_, index) => index);
  for (let row = 1; row <= first.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= second.length; column += 1) {
      const substitute = (previous[column - 1] ?? 0) + (first[row - 1] === second[column - 1] ? 0 : 1);
      current[column] = Math.min(substitute, (previous[column] ?? 0) + 1, (current[column - 1] ?? 0) + 1);
    }
    previous = current;
  }
  return previous[second.length] ?? 0;
}

/** The declared key a mistyped one was meant to be, or null when no key is that close. */
function meantKey(unknown: string): string | null {
  const wanted = lettersOf(unknown);
  let closest: { key: string; apart: number } | null = null;
  for (const key of DECLARED_KEYS) {
    const candidate = lettersOf(key);
    const apart = editsApart(wanted, candidate);
    if (apart > Math.max(1, Math.floor(Math.max(wanted.length, candidate.length) / 3))) continue;
    if (closest === null || apart < closest.apart) closest = { key, apart };
  }
  return closest?.key ?? null;
}

function readWidths(value: unknown, file: string): number[] | null {
  if (!Array.isArray(value)) {
    throw new Error(`${file}: widths takes an array of positive integers, got ${JSON.stringify(value)}`);
  }
  for (const width of value) {
    if (typeof width !== "number" || !Number.isInteger(width) || width < 1) {
      throw new Error(`${file}: widths takes positive integers, got ${JSON.stringify(width)}`);
    }
  }
  return value;
}

function readStorageState(value: unknown, file: string): string | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || value === "") {
    throw new Error(`${file}: storageState takes a path to a Playwright storage state, got ${JSON.stringify(value)}`);
  }
  return value;
}

function readBase(value: unknown, file: string): string | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || value === "") {
    throw new Error(`${file}: base takes the URL every route is resolved against, got ${JSON.stringify(value)}`);
  }
  if (!isHttpUrl(value)) {
    throw new Error(`${file}: base takes an absolute http(s) URL, got ${JSON.stringify(value)}`);
  }
  return value;
}

function readDesign(value: unknown, file: string): boolean | null {
  if (value === undefined) return null;
  if (typeof value !== "boolean") {
    throw new Error(`${file}: design takes true or false, got ${JSON.stringify(value)}`);
  }
  return value;
}

const carries = (list: readonly string[], value: string): boolean => list.includes(value);

function readException(value: unknown, index: number, file: string): DesignException {
  const at = `exceptions[${index}]`;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${file}: ${at} takes { check, place, reason }, got ${JSON.stringify(value)}`);
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (carries(EXCEPTION_KEYS, key)) continue;
    throw new Error(`${file}: ${at}.${key} is not a key an exception declares (${EXCEPTION_KEYS.join(", ")})`);
  }
  const check = record["check"];
  if (typeof check !== "string" || check === "") {
    throw new Error(`${file}: ${at}.check takes one of the nine design checks (${DESIGN_RULES.join(", ")}), got ${JSON.stringify(check)}`);
  }
  if (check !== "design" && carries(CHECKS, check)) {
    throw new Error(`${file}: ${at} names the floor "${check}"; the floors take no exception`);
  }
  if (!carries(DESIGN_RULES, check)) {
    throw new Error(`${file}: ${at}.check "${check}" is not one of the nine design checks (${DESIGN_RULES.join(", ")})`);
  }
  const place = record["place"];
  if (typeof place !== "string" || place.trim() === "") {
    throw new Error(`${file}: ${at}.place takes a CSS selector naming where the check stays silent, got ${JSON.stringify(place)}`);
  }
  const reason = record["reason"];
  if (typeof reason !== "string" || reason.trim() === "") {
    throw new Error(`${file}: ${at} declares no reason; every exception names the check, the place and why the place is allowed`);
  }
  return { check: check as DesignRule, place, reason };
}

function readExceptions(value: unknown, file: string): DesignException[] | null {
  if (value === undefined) return null;
  if (!Array.isArray(value)) {
    throw new Error(`${file}: exceptions takes an array of { check, place, reason }, got ${JSON.stringify(value)}`);
  }
  return value.map((entry, index) => readException(entry, index, file));
}

function readRoutes(value: unknown, file: string): string[] | null {
  if (value === undefined) return null;
  if (!Array.isArray(value)) {
    throw new Error(`${file}: routes takes an array of paths, got ${JSON.stringify(value)}`);
  }
  for (const route of value) {
    if (typeof route !== "string" || route === "") {
      throw new Error(`${file}: routes takes paths, got ${JSON.stringify(route)}`);
    }
  }
  return value;
}

function readValue(value: unknown, file: string): FloorConfig {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(
      `${file}: a config is an object of base, routes, widths, storageState, design and exceptions, got ${JSON.stringify(value)}`,
    );
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if ((DECLARED_KEYS as readonly string[]).includes(key)) continue;
    const meant = meantKey(key);
    const hint = meant === null ? "" : `; did you mean ${meant}?`;
    throw new Error(`${file}: ${JSON.stringify(key)} is not a key a config declares (${DECLARED_KEYS.join(", ")})${hint}`);
  }
  const base = readBase(record["base"], file);
  const routes = readRoutes(record["routes"], file);
  const widths = record["widths"] === undefined ? null : readWidths(record["widths"], file);
  const storageState = readStorageState(record["storageState"], file);
  const design = readDesign(record["design"], file);
  const exceptions = readExceptions(record["exceptions"], file);
  return {
    ...(base === null ? {} : { base }),
    ...(routes === null ? {} : { routes }),
    ...(widths === null ? {} : { widths }),
    ...(storageState === null ? {} : { storageState }),
    ...(design === null ? {} : { design }),
    ...(exceptions === null ? {} : { exceptions }),
  };
}

/** The config in `root`, or null when the project declares none. A JSON file is parsed; a
 *  module is imported and its default export read. */
export async function readFloorConfig(root: string): Promise<FloorConfig | null> {
  const directory = resolve(root);
  const name = CONFIG_NAMES.find((candidate) => existsSync(join(directory, candidate)));
  if (name === undefined) return null;
  const file = join(directory, name);
  if (name.endsWith(".json")) return readValue(JSON.parse(readFileSync(file, "utf8")) as unknown, name);
  const loaded = (await import(pathToFileURL(file).href)) as { default?: unknown };
  return readValue(loaded.default, name);
}
