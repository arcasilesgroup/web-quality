// The project's own declaration: which pages, at which widths, under which session. A
// config that cannot be read is refused by file and by field, never silently ignored.

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFloorConfig } from "../src/config.ts";

const made: string[] = [];

function project(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), "web-floor-config-"));
  made.push(root);
  for (const [name, content] of Object.entries(files)) writeFileSync(join(root, name), content);
  return root;
}

afterEach(() => {
  for (const root of made.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("a project with no config", () => {
  test("declares nothing, and that is not an error", async () => {
    expect(await readFloorConfig(project({}))).toBeNull();
  });
});

describe("web-floor.config.json", () => {
  test("carries the base URL, the routes, the widths and the session", async () => {
    const root = project({
      "web-floor.config.json": JSON.stringify({
        base: "http://127.0.0.1:4399/",
        routes: ["/", "/about"],
        widths: [390, 1440],
        storageState: ".auth/state.json",
      }),
    });
    expect(await readFloorConfig(root)).toEqual({
      base: "http://127.0.0.1:4399/",
      routes: ["/", "/about"],
      widths: [390, 1440],
      storageState: ".auth/state.json",
    });
  });

  test("names only the fields it declares", async () => {
    expect(await readFloorConfig(project({ "web-floor.config.json": JSON.stringify({ base: "https://a.test/" }) }))).toEqual({
      base: "https://a.test/",
    });
  });

  test("refuses widths that are not positive integers, naming the value and the file", async () => {
    const root = project({ "web-floor.config.json": JSON.stringify({ widths: [390, 0] }) });
    await expect(readFloorConfig(root)).rejects.toThrow("web-floor.config.json: widths takes positive integers, got 0");
  });

  test("refuses a storageState that is not a path", async () => {
    const root = project({ "web-floor.config.json": JSON.stringify({ storageState: 42 }) });
    await expect(readFloorConfig(root)).rejects.toThrow("web-floor.config.json: storageState takes a path");
  });

  test("refuses a base that is not a URL string, naming the value and the file", async () => {
    const root = project({ "web-floor.config.json": JSON.stringify({ base: 4399 }) });
    await expect(readFloorConfig(root)).rejects.toThrow(
      'web-floor.config.json: base takes the URL every route is resolved against, got 4399',
    );
  });

  test("refuses a routes list it cannot read, rather than measuring / instead", async () => {
    const single = project({ "web-floor.config.json": JSON.stringify({ base: "http://127.0.0.1:4399/", routes: "/about" }) });
    await expect(readFloorConfig(single)).rejects.toThrow('web-floor.config.json: routes takes an array of paths, got "/about"');
    const mixed = project({ "web-floor.config.json": JSON.stringify({ routes: ["/about", 5] }) });
    await expect(readFloorConfig(mixed)).rejects.toThrow("web-floor.config.json: routes takes paths, got 5");
  });

  test("refuses a config that is not an object of the four fields", async () => {
    const root = project({ "web-floor.config.json": "null" });
    await expect(readFloorConfig(root)).rejects.toThrow("web-floor.config.json: a config is an object of base, routes, widths and storageState, got null");
  });

  test("reads a JSON file first when a project happens to carry two", async () => {
    const root = project({
      "web-floor.config.json": JSON.stringify({ base: "https://json.test/" }),
      "web-floor.config.mjs": "export default { base: 'https://module.test/' };",
    });
    expect(await readFloorConfig(root)).toEqual({ base: "https://json.test/" });
  });
});

describe("a config written as a module", () => {
  test("is imported, and its default export read", async () => {
    const root = project({ "web-floor.config.mjs": "export default { routes: ['/', '/pricing'], widths: [820] };" });
    expect(await readFloorConfig(root)).toEqual({ routes: ["/", "/pricing"], widths: [820] });
  });
});
