// The optional DTCG file: the colours a page is allowed to paint. Only colours are read,
// because only colours have a measurement here.

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readTokenColours } from "../src/tokens.ts";

const made: string[] = [];

function tokensFile(tree: unknown): string {
  const root = mkdtempSync(join(tmpdir(), "web-floor-tokens-"));
  made.push(root);
  const path = join(root, "tokens.json");
  writeFileSync(path, JSON.stringify(tree));
  return path;
}

afterEach(() => {
  for (const root of made.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("reading a token tree", () => {
  test("a six-digit hex is kept as written, in one case", () => {
    const path = tokensFile({ brand: { ink: { $type: "color", $value: "#1A2B3C" } } });
    expect(readTokenColours(path)).toEqual(["#1a2b3c"]);
  });

  test("a three-digit hex expands to six", () => {
    expect(readTokenColours(tokensFile({ ink: { $value: "#FFF" } }))).toEqual(["#ffffff"]);
  });

  test("components and an explicit hex are both read, and a nested group is walked", () => {
    const path = tokensFile({
      palette: {
        ink: { $value: { colorSpace: "srgb", components: [1, 0, 0] } },
        paper: { $value: { hex: "#00ff00" } },
      },
    });
    expect(readTokenColours(path).sort()).toEqual(["#00ff00", "#ff0000"]);
  });

  test("a colour space other than srgb is refused by name rather than guessed", () => {
    const path = tokensFile({ ink: { $value: { colorSpace: "display-p3", components: [0.2, 0.3, 0.4] } } });
    expect(() => readTokenColours(path)).toThrow('unsupported DTCG colour space "display-p3"');
  });

  test("values that are not colours are not colours", () => {
    const path = tokensFile({ spacing: { sm: { $value: "4px" } }, motion: { fast: { $value: 120 } } });
    expect(readTokenColours(path)).toEqual([]);
  });

  test("a tree that repeats a colour reports it once", () => {
    const path = tokensFile({ a: { $value: "#000000" }, b: { $value: "#000000" } });
    expect(readTokenColours(path)).toEqual(["#000000"]);
  });
});
