// The one part of contrast with exactly one correct answer: relative luminance, the
// ratio between two of them, and the floor a run of text has to reach. The ground itself
// is sampled from a screenshot, so the sampling rule — the least contrast a real patch
// produces, not the worst single pixel — is asserted against a synthetic bitmap.

import { describe, expect, test } from "bun:test";
import type { RunRow } from "../src/collect.ts";
import { composite, hex, luminance, ratio, requiredRatio, type Channels } from "../src/colour.ts";
import { contrastFindings } from "../src/contrast.ts";
import type { Bitmap } from "../src/png.ts";

const BLACK: Channels = [0, 0, 0];
const WHITE: Channels = [255, 255, 255];

describe("relative luminance", () => {
  test("is 0 for black and 1 for white", () => {
    expect(luminance(BLACK)).toBe(0);
    expect(luminance(WHITE)).toBe(1);
  });

  test("weights green over red over blue, as the standard does", () => {
    expect(luminance([0, 255, 0])).toBeCloseTo(0.7152, 4);
    expect(luminance([255, 0, 0])).toBeCloseTo(0.2126, 4);
    expect(luminance([0, 0, 255])).toBeCloseTo(0.0722, 4);
  });
});

describe("the contrast ratio", () => {
  test("runs from 1 to 21 and does not care which colour came first", () => {
    expect(ratio(1, 1)).toBe(1);
    expect(ratio(0, 1)).toBe(21);
    expect(ratio(1, 0)).toBe(21);
  });
});

describe("a translucent ink", () => {
  test("is read as the blend a person sees, not as the value it declares", () => {
    expect(composite([0, 0, 0, 255], WHITE)).toEqual([0, 0, 0]);
    expect(composite([0, 0, 0, 0], WHITE)).toEqual([255, 255, 255]);
    expect(composite([0, 0, 0, 128], WHITE)).toEqual([127, 127, 127]);
  });
});

describe("the floor a run has to reach", () => {
  test("AA asks 4.5:1, or 3:1 once the text is large", () => {
    expect(requiredRatio(16, 400, "aa")).toEqual({ ratio: 4.5, large: false });
    expect(requiredRatio(24, 400, "aa")).toEqual({ ratio: 3, large: true });
    expect(requiredRatio(18.66, 700, "aa")).toEqual({ ratio: 3, large: true });
    expect(requiredRatio(18.66, 400, "aa")).toEqual({ ratio: 4.5, large: false });
  });

  test("AAA asks 7:1, or 4.5:1 once the text is large", () => {
    expect(requiredRatio(16, 400, "aaa")).toEqual({ ratio: 7, large: false });
    expect(requiredRatio(24, 400, "aaa")).toEqual({ ratio: 4.5, large: true });
  });
});

describe("a colour, as a finding quotes it", () => {
  test("is written as six digits, zero-padded", () => {
    expect(hex([255, 255, 255])).toBe("#ffffff");
    expect(hex([1, 2, 3])).toBe("#010203");
  });
});

const WIDTH = 100;
const HEIGHT = 100;

/** A white page with the first `dark` pixels of the crop painted black. */
function bitmapWithPatch(dark: number): Bitmap {
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4).fill(255);
  for (let index = 0; index < dark; index += 1) {
    const y = 10 + Math.floor(index / 20);
    const x = 10 + (index % 20);
    const at = (WIDTH * y + x) * 4;
    pixels[at] = 0;
    pixels[at + 1] = 0;
    pixels[at + 2] = 0;
  }
  return { width: WIDTH, height: HEIGHT, pixels };
}

function run(overrides: Partial<RunRow> = {}): RunRow {
  return {
    selector: "p.lead",
    key: "p:nth-of-type(1)",
    text: "The quick brown fox",
    box: { x: 10, y: 10, w: 20, h: 20 },
    lines: [{ x: 10, y: 10, w: 20, h: 10, run: "0:0" }],
    ink: [26, 26, 26, 255],
    fontSize: 16,
    fontWeight: 400,
    fixed: false,
    covered: false,
    ...overrides,
  };
}

const options = { page: "/", width: 390, level: "aa" as const, scale: 1, topInDocument: 0 };

describe("the ground under a run", () => {
  test("is the ground the ink actually sits on, and the measured ratio is the finding", () => {
    const findings = contrastFindings(bitmapWithPatch(0), [run({ ink: [170, 170, 170, 255] })], options);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toBe(
      '"The quick brown fox" in p.lead measures 2.32:1 (#aaaaaa on #ffffff at 16px); the floor is 4.5:1',
    );
  });

  test("readable ink on its own ground reports nothing", () => {
    expect(contrastFindings(bitmapWithPatch(0), [run()], options)).toEqual([]);
  });

  test("a dark patch under a heading is a finding, even though most of the ground is light", () => {
    // 40 of the crop's 400 pixels are black: a tenth, past the fifth percentile, so the
    // patch — not the white around it — is the ground this text was read against.
    const findings = contrastFindings(bitmapWithPatch(40), [run({ ink: [112, 112, 112, 255] })], options);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain("on #000000");
  });

  test("grain smaller than the fifth percentile does not read as a defect", () => {
    // The same ink, the same page, 16 dark pixels instead of 40: under 5% of the crop, so
    // the ground is still the white the text sits on, and the text passes there.
    expect(contrastFindings(bitmapWithPatch(16), [run({ ink: [112, 112, 112, 255] })], options)).toEqual([]);
  });

  test("a translucent ink is measured as the blend it paints", () => {
    const findings = contrastFindings(bitmapWithPatch(0), [run({ ink: [0, 0, 0, 128] })], options);
    expect(findings[0]?.message).toContain("measures 4.00:1");
  });

  test("a run wholly outside the capture is skipped, rather than measured against invented paper", () => {
    const outside = run({ box: { x: 200, y: 10, w: 20, h: 20 }, ink: [250, 250, 250, 255] });
    expect(contrastFindings(bitmapWithPatch(0), [outside], options)).toEqual([]);
  });

  test("a run of colour emoji paints its own colours, so a measured ratio would describe nothing", () => {
    expect(contrastFindings(bitmapWithPatch(0), [run({ text: "🎉", ink: [250, 250, 250, 255] })], options)).toEqual([]);
  });

  test("a run with no ink at all is not painted, and is not measured", () => {
    expect(contrastFindings(bitmapWithPatch(0), [run({ ink: [255, 255, 255, 0] })], options)).toEqual([]);
  });

  test("a run whose glyphs are covered by an opaque element above it is not measured", () => {
    expect(contrastFindings(bitmapWithPatch(0), [run({ covered: true, ink: [170, 170, 170, 255] })], options)).toEqual([]);
  });
});
