// What the tarball is allowed to carry: the built package and the four documents that
// make it installable and attributable. Nothing else — no source, no tests, no scripts,
// no build leftovers — because a published version cannot be edited afterwards.
//
// `bun run scripts/tarball.ts` asserts the file list npm would pack. `--list <file>`
// asserts a list already written out, one path per line, which is how the release
// workflow checks the exact tarball it is about to publish.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** The whole of what a consumer needs, and the only paths the package may ship. */
const DIST = "dist/";
const DOCUMENTS = new Set(["package.json", "README.md", "LICENSE", "NOTICE.md", "CHANGELOG.md"]);

/** The two entry points a consumer reaches: the command, and the API. */
const REQUIRED = ["dist/cli.js", "dist/floor.js", "dist/floor.d.ts"];

/** Every path the rules refuse, with the reason, so one run names all of them. */
export function refusals(paths: readonly string[]): string[] {
  return paths.flatMap((path) => {
    if (path.endsWith("/")) return [];
    if (DOCUMENTS.has(path)) return [];
    if (path.startsWith(DIST)) return [];
    if (path.startsWith("src/")) return [`${path}: the source does not ship; dist/ is what runs`];
    if (path.startsWith("tests/") || path.startsWith("scripts/")) return [`${path}: development only`];
    return [`${path}: not in the package's file list`];
  });
}

/** What the rules demand and the list does not have. */
export function absences(paths: readonly string[]): string[] {
  const carried = new Set(paths.filter((path) => !path.endsWith("/")));
  return REQUIRED.filter((path) => !carried.has(path)).map((path) => `${path}: missing from the tarball`);
}

/** One sentence a person can act on, or null when the package is what it claims to be. */
export function complaint(paths: readonly string[]): string | null {
  const problems = [...refusals(paths), ...absences(paths)];
  return problems.length === 0 ? null : problems.join("\n");
}

export interface PackedFile {
  readonly path: string;
  /** The mode npm will write, which is what decides whether `npx` can run a bin. */
  readonly mode: number;
}

/** The files npm would pack now, with the mode each one ships with. */
export function packedFiles(): PackedFile[] {
  const packed = Bun.spawnSync(["npm", "pack", "--dry-run", "--json"], { stdout: "pipe", stderr: "inherit" });
  if (packed.exitCode !== 0) throw new Error("npm pack --dry-run failed; see the output above");
  // The prepack build prints to the same stream, so the report is the JSON that starts a
  // line of its own rather than the first character npm happened to write.
  const written = packed.stdout.toString();
  const at = written.search(/^\[/m);
  if (at === -1) throw new Error("npm pack --dry-run printed no JSON report");
  const report = JSON.parse(written.slice(at)) as { files: PackedFile[] }[];
  return report[0]?.files ?? [];
}

function assertClean(paths: readonly string[], described: string): void {
  const problem = complaint(paths);
  if (problem !== null) {
    console.error(`::error::${described} is not publishable:\n${problem}`);
    process.exit(1);
  }
  console.log(`${described}: ${paths.length} paths, every one of them production.`);
}

if (import.meta.main) {
  const listAt = process.argv.indexOf("--list");
  if (listAt === -1) {
    assertClean(
      packedFiles().map((file) => file.path),
      "the tarball npm would pack",
    );
  } else {
    const file = process.argv[listAt + 1];
    if (file === undefined) {
      console.error("::error::--list needs a file of paths, one per line");
      process.exit(2);
    }
    // `tar -tzf` names every path inside the archive's single `package/` directory; the
    // rules below are written against the paths a consumer's `node_modules` holds.
    const listed = readFileSync(resolve(file), "utf8")
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.replace(/^package\//, ""));
    assertClean(listed, file);
  }
}
