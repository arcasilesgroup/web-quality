// The decoder, against PNGs built here byte by byte. It accepts exactly what
// `page.screenshot()` emits — 8 bits, RGB or RGBA, non-interlaced — and refuses the rest
// by name, so a screenshot it cannot read is a loud failure rather than invented numbers.

import { describe, expect, test } from "bun:test";
import { deflateSync } from "node:zlib";
import { decodePng } from "../src/png.ts";

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function crc32(bytes: Buffer): number {
  let crc = 0xffff_ffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb8_8320 : crc >>> 1;
  }
  return (crc ^ 0xffff_ffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const header = Buffer.alloc(4);
  header.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([header, body, crc]);
}

interface Shape {
  readonly width: number;
  readonly height: number;
  /** 3 for RGB, 4 for RGBA. */
  readonly channels: 3 | 4;
  /** One buffer per scanline: its filter byte, then the bytes it filters. */
  readonly scanlines: readonly Buffer[];
  readonly bitDepth?: number;
  readonly colourType?: number;
  readonly interlace?: number;
}

function png(shape: Shape): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(shape.width, 0);
  header.writeUInt32BE(shape.height, 4);
  header[8] = shape.bitDepth ?? 8;
  header[9] = shape.colourType ?? (shape.channels === 4 ? 6 : 2);
  header[10] = 0;
  header[11] = 0;
  header[12] = shape.interlace ?? 0;
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(shape.scanlines))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function scanline(filter: number, ...values: readonly number[]): Buffer {
  return Buffer.from([filter, ...values]);
}

describe("a screenshot this decoder accepts", () => {
  test("RGB pixels arrive as opaque RGBA, row by row", () => {
    const bitmap = decodePng(
      png({
        width: 2,
        height: 2,
        channels: 3,
        scanlines: [scanline(0, 255, 0, 0, 0, 255, 0), scanline(0, 0, 0, 255, 10, 20, 30)],
      }),
    );
    expect(bitmap.width).toBe(2);
    expect(bitmap.height).toBe(2);
    expect([...bitmap.pixels]).toEqual([
      255, 0, 0, 255, 0, 255, 0, 255,
      0, 0, 255, 255, 10, 20, 30, 255,
    ]);
  });

  test("alpha is kept, because a translucent ink is part of a contrast measurement", () => {
    const bitmap = decodePng(png({ width: 1, height: 1, channels: 4, scanlines: [scanline(0, 10, 20, 30, 40)] }));
    expect([...bitmap.pixels]).toEqual([10, 20, 30, 40]);
  });

  test("an `up`-filtered scanline is rebuilt from the row above it", () => {
    const bitmap = decodePng(
      png({
        width: 1,
        height: 2,
        channels: 3,
        scanlines: [scanline(0, 100, 100, 100), scanline(2, 10, 10, 10)],
      }),
    );
    expect([...bitmap.pixels]).toEqual([100, 100, 100, 255, 110, 110, 110, 255]);
  });

  test("a `sub`-filtered scanline is rebuilt from the bytes to its left", () => {
    const bitmap = decodePng(
      png({ width: 2, height: 1, channels: 3, scanlines: [scanline(1, 100, 50, 25, 10, 10, 10)] }),
    );
    expect([...bitmap.pixels]).toEqual([100, 50, 25, 255, 110, 60, 35, 255]);
  });
});

describe("a PNG this decoder refuses", () => {
  const valid = { width: 1, height: 1, channels: 3 as const };

  test("something that is not a PNG is named as such", () => {
    expect(() => decodePng(Buffer.from("JFIF-nothing-here-at-all"))).toThrow("the screenshot is not a PNG");
  });

  test("a bit depth other than 8 is refused by its number", () => {
    expect(() => decodePng(png({ ...valid, bitDepth: 16, scanlines: [scanline(0, 0, 0, 0)] }))).toThrow(
      "unsupported PNG bit depth 16",
    );
  });

  test("an interlaced PNG is refused, because every coordinate would point at the wrong pixel", () => {
    expect(() => decodePng(png({ ...valid, interlace: 1, scanlines: [scanline(0, 0, 0, 0)] }))).toThrow(
      "unsupported interlaced PNG",
    );
  });

  test("a colour type this decoder has no channels for is refused by its number", () => {
    expect(() => decodePng(png({ ...valid, colourType: 0, scanlines: [scanline(0, 0)] }))).toThrow(
      "unsupported PNG colour type 0",
    );
  });

  test("a PNG with no image data says so", () => {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(1, 0);
    header.writeUInt32BE(1, 4);
    header[8] = 8;
    header[9] = 2;
    const empty = Buffer.concat([SIGNATURE, chunk("IHDR", header), chunk("IEND", Buffer.alloc(0))]);
    expect(() => decodePng(empty)).toThrow("the PNG carries no image data");
  });
});
