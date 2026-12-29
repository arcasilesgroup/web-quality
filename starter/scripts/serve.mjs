// A local server that answers like Cloudflare Pages does with the built dist/ folder, so
// the preview and the tests check the same behaviour: `_headers` is sent with every
// response, and an address without a file answers 404 with dist/404.html, never index.html
// and a 200.
import { createReadStream, existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".woff2": "font/woff2",
};

/** Parse a Pages `_headers` file into `{ pattern, headers }` rules, later rules overriding earlier ones. */
export function parseHeaderRules(text) {
  const rules = [];
  let current = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    if (!/^\s/.test(rawLine)) {
      current = { pattern: line, headers: {} };
      rules.push(current);
      continue;
    }
    if (current === null) continue;
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    current.headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  return rules;
}

function matchesPattern(pattern, urlPath) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`).test(urlPath);
}

/** Every header rule whose pattern matches the path, merged in file order. */
export function headersFor(rules, urlPath) {
  const path = urlPath.split("?")[0];
  const merged = {};
  for (const rule of rules) {
    if (matchesPattern(rule.pattern, path)) Object.assign(merged, rule.headers);
  }
  return merged;
}

/** The file Pages serves for a URL from dist/, or null when no file answers it. */
export function resolveStaticFile(distRoot, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0]);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const relative = normalize(decoded).replace(/^(\.\.[/\\])+/, "");
  const clean = relative.replace(/^[/\\]+/, "").replace(/[/\\]+$/, "");
  if (clean === "" || clean === ".") {
    const home = resolve(distRoot, "index.html");
    return existsSync(home) ? home : null;
  }
  // Pages treats root deployment rules as settings, never as public files.
  if (clean === "_headers" || clean === "_redirects") return null;
  const candidates = [clean];
  if (extname(clean) === "") {
    candidates.push(`${clean}.html`, join(clean, "index.html"));
  }
  for (const candidate of candidates) {
    const full = resolve(distRoot, candidate);
    if (full !== distRoot && !full.startsWith(`${distRoot}${sep}`)) continue;
    try {
      if (statSync(full).isFile()) return full;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

/** Serves a built folder on 127.0.0.1 at `port` (0 picks a free port) and resolves once listening. */
export async function createSiteServer(distRoot, port = 0) {
  const root = resolve(distRoot);
  const headersFile = resolve(root, "_headers");
  const rules = existsSync(headersFile) ? parseHeaderRules(readFileSync(headersFile, "utf8")) : [];
  const notFoundFile = resolve(root, "404.html");
  const hasNotFoundPage = existsSync(notFoundFile);

  const server = createServer((request, response) => {
    const urlPath = request.url ?? "/";
    const headers = headersFor(rules, urlPath);
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { ...headers, allow: "GET, HEAD", "content-type": "text/plain; charset=utf-8" });
      response.end("Method not allowed\n");
      return;
    }
    const file = resolveStaticFile(root, urlPath);
    if (file === null) {
      response.writeHead(404, {
        ...headers,
        "content-type": hasNotFoundPage ? CONTENT_TYPES[".html"] : "text/plain; charset=utf-8",
        "cache-control": "no-store",
      });
      if (request.method === "HEAD") response.end();
      else if (hasNotFoundPage) createReadStream(notFoundFile).pipe(response);
      else response.end("Not found\n");
      return;
    }
    const info = statSync(file);
    response.writeHead(200, {
      ...headers,
      "content-type": CONTENT_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
      "content-length": info.size,
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    createReadStream(file).pipe(response);
  });

  await new Promise((resolveListening, rejectListening) => {
    server.once("error", rejectListening);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", rejectListening);
      resolveListening();
    });
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    server.close();
    throw new Error("the preview server did not report a port");
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolveClosed) => {
        server.close(() => resolveClosed());
        server.closeAllConnections();
      }),
  };
}

function parseCli(argv) {
  let dir = "dist";
  let port = Number(process.env.PORT ?? 4321);
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--dir") dir = argv[(index += 1)] ?? dir;
    else if (argv[index] === "--port") port = Number(argv[(index += 1)] ?? port);
    else throw new Error(`unknown argument ${argv[index]}; use --dir <folder> and --port <number>`);
  }
  if (!Number.isInteger(port) || port < 0) throw new Error(`not a port: ${port}`);
  return { dir, port };
}

const isMain = process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));

if (isMain) {
  const { dir, port } = parseCli(process.argv.slice(2));
  const server = await createSiteServer(dir, port);
  console.log(`Serving ${dir}/ at ${server.url}/ (headers from ${dir}/_headers, 404 from ${dir}/404.html)`);
  const stop = () => {
    void server.close().then(() => process.exit(0));
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
