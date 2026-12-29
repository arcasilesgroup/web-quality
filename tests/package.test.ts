// The package as a consumer receives it. npm cannot edit a published version afterwards,
// so what the tarball carries is asserted here rather than discovered after a release:
// dist/ ships, src/ does not, and every path the manifest promises is really inside.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { absences, complaint, packedFiles, refusals } from "../scripts/tarball.ts";

const root = resolve(import.meta.dir, "..");
const manifest = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as {
  name: string;
  private?: boolean;
  license: string;
  bin: Record<string, string>;
  exports: Record<string, Record<string, string> | string>;
  files: string[];
};

const packed = packedFiles();
const paths = packed.map((file) => file.path);
const modeOf = (path: string): number => packed.find((file) => file.path === path)?.mode ?? 0;

describe("what the tarball carries", () => {
  test("dist/ and never src/: the source does not ship, the build does", () => {
    expect(paths.some((path) => path.startsWith("dist/"))).toBe(true);
    expect(paths.filter((path) => path.startsWith("src/"))).toEqual([]);
    expect(paths.filter((path) => path.startsWith("tests/") || path.startsWith("scripts/"))).toEqual([]);
  });

  test("nothing the rules refuse, and every entry point they require", () => {
    expect(refusals(paths)).toEqual([]);
    expect(absences(paths)).toEqual([]);
    expect(complaint(paths)).toBeNull();
  });

  test("the licence travels with the code it licenses", () => {
    expect(paths).toContain("LICENSE");
    expect(manifest.license).toBe("Apache-2.0");
  });

  test("the ready check ships the ai-geo-seo probe unchanged beside its bundle", () => {
    expect(paths).toContain("dist/geo-seo/probe.mjs");
    expect(paths).toContain("dist/geo-seo/probe.d.mts");
  });
});

describe("what the manifest promises", () => {
  test("every bin target is inside the tarball and executable", () => {
    for (const [name, target] of Object.entries(manifest.bin)) {
      const path = target.replace(/^\.\//, "");
      expect({ name, path, present: paths.includes(path) }).toEqual({ name, path, present: true });
      expect({ name, executable: (modeOf(path) & 0o111) !== 0 }).toEqual({ name, executable: true });
    }
  });

  test("both names a reader may type land on the same command", () => {
    expect(manifest.bin["web-floor"]).toBe(manifest.bin["web-quality"]);
  });

  test("every export target is inside the tarball", () => {
    for (const target of Object.values(manifest.exports)) {
      const files = typeof target === "string" ? [target] : Object.values(target);
      for (const file of files) expect(paths).toContain(file.replace(/^\.\//, ""));
    }
  });

  test("the package is the public identity this release claims", () => {
    expect(manifest.name).toBe("@arcasiles/web-quality");
    expect(manifest.private).toBeUndefined();
  });
});
