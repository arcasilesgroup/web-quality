// Trusted publishing has two floors, published by npm: npm CLI 11.5.1 and Node 22.14.0.
// Below either one, `npm publish --provenance` fails — or worse, publishes without an
// attestation and nobody notices. The release workflow therefore refuses early, by name,
// instead of discovering it after a tag has already been pushed.

import { execFileSync } from "node:child_process";

/** The release toolchain npm requires for an OIDC publish with provenance. */
export const FLOORS = {
  node: [22, 14, 0],
  npm: [11, 5, 1],
} as const satisfies Record<string, readonly [number, number, number]>;

/** A version as numbers, ignoring a prerelease or build suffix. */
function parsed(version: string): number[] {
  return version
    .trim()
    .replace(/^v/, "")
    .split("-")[0]
    ?.split(".")
    .map((part) => Number.parseInt(part, 10))
    .map((part) => (Number.isNaN(part) ? 0 : part)) ?? [];
}

/** Whether `actual` is older than `minimum`. Equal or newer is not below. */
export function belowFloor(actual: string, minimum: readonly [number, number, number]): boolean {
  const [major = 0, minor = 0, patch = 0] = parsed(actual);
  for (const [index, floor] of minimum.entries()) {
    const found = [major, minor, patch][index] ?? 0;
    if (found !== floor) return found < floor;
  }
  return false;
}

/** Every floor that is not met, as the line a release run prints before it stops. */
export function unmet(versions: Readonly<Record<keyof typeof FLOORS, string>>): string[] {
  return Object.entries(FLOORS).flatMap(([tool, minimum]) => {
    const actual = versions[tool as keyof typeof FLOORS];
    return belowFloor(actual, minimum)
      ? [`${tool} ${actual} is below ${minimum.join(".")}, which an npm publish with provenance requires`]
      : [];
  });
}

if (import.meta.main) {
  // Both asked of the binaries on PATH, the ones `npm publish` runs on: this script runs
  // under Bun, whose `process.versions.node` describes Bun, not the Node that publishes.
  const versions = {
    node: execFileSync("node", ["--version"], { encoding: "utf8" }).trim(),
    npm: execFileSync("npm", ["--version"], { encoding: "utf8" }).trim(),
  };
  const problems = unmet(versions);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`::error::${problem}`);
    process.exit(1);
  }
  console.log(`node ${versions.node} and npm ${versions.npm} on PATH can publish with provenance.`);
}
