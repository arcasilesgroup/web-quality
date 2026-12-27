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

  test("turns the opt-in design pass on with design: true and carries its allowed places", async () => {
    const root = project({
      "web-floor.config.json": JSON.stringify({
        design: true,
        exceptions: [{ check: "side-stripe", place: ".settings-row", reason: "the settings list marks the current row" }],
      }),
    });
    expect(await readFloorConfig(root)).toEqual({
      design: true,
      exceptions: [{ check: "side-stripe", place: ".settings-row", reason: "the settings list marks the current row" }],
    });
  });

  test("refuses a design switch that is not true or false", async () => {
    const root = project({ "web-floor.config.json": JSON.stringify({ design: "yes" }) });
    await expect(readFloorConfig(root)).rejects.toThrow('web-floor.config.json: design takes true or false, got "yes"');
  });

  test("refuses a design exception with no reason, or an empty one", async () => {
    const missing = project({
      "web-floor.config.json": JSON.stringify({ exceptions: [{ check: "capitals", place: ".badge" }] }),
    });
    await expect(readFloorConfig(missing)).rejects.toThrow(
      "web-floor.config.json: exceptions[0] declares no reason; every exception names the check, the place and why the place is allowed",
    );
    const blank = project({
      "web-floor.config.json": JSON.stringify({ exceptions: [{ check: "capitals", place: ".badge", reason: "  " }] }),
    });
    await expect(readFloorConfig(blank)).rejects.toThrow("exceptions[0] declares no reason");
  });

  test("refuses an exception on a floor: the floors take no exception", async () => {
    const root = project({
      "web-floor.config.json": JSON.stringify({ exceptions: [{ check: "contrast", place: ".hero", reason: "it looks fine" }] }),
    });
    await expect(readFloorConfig(root)).rejects.toThrow(
      'web-floor.config.json: exceptions[0] names the floor "contrast"; the floors take no exception',
    );
  });

  test("refuses an exception that names no design check, no place or an undeclared key", async () => {
    const unknown = project({
      "web-floor.config.json": JSON.stringify({ exceptions: [{ check: "gradients", place: ".hero", reason: "a reason" }] }),
    });
    await expect(readFloorConfig(unknown)).rejects.toThrow(
      'web-floor.config.json: exceptions[0].check "gradients" is not one of the nine design checks (capitals, separators, nested-borders, side-stripe, decoration, heading-spacing, control-heights, selection-weight, filled-buttons)',
    );
    const noPlace = project({
      "web-floor.config.json": JSON.stringify({ exceptions: [{ check: "capitals", place: " ", reason: "a reason" }] }),
    });
    await expect(readFloorConfig(noPlace)).rejects.toThrow("exceptions[0].place takes a CSS selector");
    const extraKey = project({
      "web-floor.config.json": JSON.stringify({
        exceptions: [{ check: "capitals", place: ".badge", reason: "a reason", waives: true }],
      }),
    });
    await expect(readFloorConfig(extraKey)).rejects.toThrow("exceptions[0].waives is not a key an exception declares (check, place, reason)");
    const notList = project({ "web-floor.config.json": JSON.stringify({ exceptions: { check: "capitals" } }) });
    await expect(readFloorConfig(notList)).rejects.toThrow("web-floor.config.json: exceptions takes an array of { check, place, reason }");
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

  test("refuses a config that is not an object of the declared fields", async () => {
    const root = project({ "web-floor.config.json": "null" });
    await expect(readFloorConfig(root)).rejects.toThrow(
      "web-floor.config.json: a config is an object of base, routes, widths, storageState, design and exceptions, got null",
    );
  });

  test("refuses a key it does not declare, naming the file, the key and the key that was meant", async () => {
    const typo = project({ "web-floor.config.json": JSON.stringify({ base: "http://127.0.0.1:4399/", route: ["/about"] }) });
    await expect(readFloorConfig(typo)).rejects.toThrow(
      'web-floor.config.json: "route" is not a key a config declares (base, routes, widths, storageState, design, exceptions); did you mean routes?',
    );
    const shouted = project({ "web-floor.config.json": JSON.stringify({ Routs: ["/about"] }) });
    await expect(readFloorConfig(shouted)).rejects.toThrow("did you mean routes?");
    const underscored = project({ "web-floor.config.json": JSON.stringify({ storage_state: ".auth/state.json" }) });
    await expect(readFloorConfig(underscored)).rejects.toThrow("did you mean storageState?");
  });

  test("refuses a key with no declared neighbour, and invents no suggestion", async () => {
    const root = project({ "web-floor.config.json": JSON.stringify({ porcelain: true }) });
    const message = await readFloorConfig(root).then(
      () => "",
      (error: Error) => error.message,
    );
    expect(message).toBe('web-floor.config.json: "porcelain" is not a key a config declares (base, routes, widths, storageState, design, exceptions)');
  });

  test("refuses a base that is not an absolute http(s) URL, naming the file and the key, not the flag", async () => {
    const root = project({ "web-floor.config.json": JSON.stringify({ base: "127.0.0.1:4399" }) });
    const message = await readFloorConfig(root).then(
      () => "",
      (error: Error) => error.message,
    );
    expect(message).toBe('web-floor.config.json: base takes an absolute http(s) URL, got "127.0.0.1:4399"');
    expect(message).not.toContain("--base");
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
