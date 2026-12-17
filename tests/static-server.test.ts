// The local server behind `--dir`: pages, assets, modules, data, HEAD probes and the
// clean close that gives the port back. No browser here; the served bytes are the proof.

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serveFolder, type FolderServer } from "../src/static-server.ts";

const scratch: string[] = [];
const servers: FolderServer[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function site(files: Readonly<Record<string, string>>): { root: string; outside: string } {
  const root = join(mkdtempSync(join(tmpdir(), "web-quality-server-")), "site");
  scratch.push(join(root, ".."));
  for (const [name, body] of Object.entries(files)) {
    const path = join(root, name);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, body);
  }
  const outside = join(root, "..", "outside.txt");
  writeFileSync(outside, "not part of the site");
  return { root, outside };
}

async function started(directory: string): Promise<FolderServer> {
  const server = await serveFolder(directory);
  servers.push(server);
  return server;
}

/** A raw request so a path such as `/../outside.txt` reaches the server unnormalised. */
function raw(port: number, path: string, method = "GET"): Promise<{ status: number; body: string }> {
  return new Promise((resolveResponse, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => {
        body += chunk;
      });
      response.on("end", () => resolveResponse({ status: response.statusCode ?? 0, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("the folder server", () => {
  test("serves html, modules, stylesheets and fetched data with their content types", async () => {
    const { root } = site({
      "index.html": "<!doctype html><p>home</p>",
      "assets/app.js": "export const answer = 42;",
      "assets/app.css": "body { color: #1a1a1a; }",
      "data.json": '{"headline":"ready"}',
      "nested/index.html": "<!doctype html><p>nested</p>",
    });
    const server = await started(root);
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    const page = await fetch(`${server.url}/index.html`);
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(await page.text()).toContain("home");

    const script = await fetch(`${server.url}/assets/app.js`);
    expect(script.headers.get("content-type")).toContain("text/javascript");
    expect(await script.text()).toBe("export const answer = 42;");

    const style = await fetch(`${server.url}/assets/app.css`);
    expect(style.headers.get("content-type")).toContain("text/css");

    const data = await fetch(`${server.url}/data.json`);
    expect(data.headers.get("content-type")).toContain("application/json");
    expect(await data.json()).toEqual({ headline: "ready" });

    const nested = await fetch(`${server.url}/nested/index.html`);
    expect(await nested.text()).toContain("nested");
  });

  test("answers HEAD for link probes and index.html for a directory", async () => {
    const { root } = site({ "index.html": "<!doctype html><p>home</p>", "about/index.html": "<!doctype html><p>about</p>" });
    const server = await started(root);
    const port = Number(new URL(server.url).port);

    const head = await raw(port, "/about/index.html", "HEAD");
    expect(head).toEqual({ status: 200, body: "" });

    const directory = await fetch(`${server.url}/about/`);
    expect(directory.status).toBe(200);
    expect(await directory.text()).toContain("about");
  });

  test("refuses a path that escapes the folder and answers 404 for nothing there", async () => {
    const { root } = site({ "index.html": "<!doctype html><p>home</p>" });
    const server = await started(root);
    const port = Number(new URL(server.url).port);

    const escaped = await raw(port, "/..%2foutside.txt");
    expect(escaped).toEqual({ status: 404, body: "not found\n" });
    const encoded = await raw(port, "/%2e%2e%2foutside.txt");
    expect(encoded.status).toBe(404);
    expect(encoded.body).not.toContain("not part of the site");

    const missing = await fetch(`${server.url}/missing.html`);
    expect(missing.status).toBe(404);
  });

  test("gives every run a free port and releases it on close", async () => {
    const first = site({ "index.html": "<!doctype html><p>one</p>" });
    const second = site({ "index.html": "<!doctype html><p>two</p>" });
    const one = await started(first.root);
    const two = await started(second.root);
    expect(one.url).not.toBe(two.url);

    const port = new URL(one.url).port;
    await one.close();
    servers.splice(servers.indexOf(one), 1);
    expect(await raw(Number(port), "/index.html").catch(() => "refused")).toBe("refused");
  });
});
