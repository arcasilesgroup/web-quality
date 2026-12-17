// A built folder served over local HTTP: a page opened from `--dir` resolves absolute
// paths, ES modules and `fetch` the way a browser on the deployed site does. Loopback
// only, an ephemeral port so two runs never collide, and closed when the run ends.

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";

export interface FolderServer {
  /** The loopback origin the folder is served from. */
  readonly url: string;
  /** Stops the listener and resolves once it is closed. */
  close(): Promise<void>;
}

const LOOPBACK = "127.0.0.1";

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".wasm": "application/wasm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

async function statOrNull(path: string) {
  try {
    return await stat(path);
  } catch {
    return null;
  }
}

function notFound(response: ServerResponse): void {
  response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
  response.end("not found\n");
}

/** The file under `root` the request names, or the response that names why it has none. */
async function serve(root: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { allow: "GET, HEAD", "content-type": "text/plain; charset=utf-8" });
    response.end("method not allowed\n");
    return;
  }
  const url = new URL(request.url ?? "/", `http://${LOOPBACK}`);
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    response.end("bad request\n");
    return;
  }
  if (pathname.includes("\0")) {
    response.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    response.end("bad request\n");
    return;
  }
  let file = resolve(root, `.${pathname}`);
  if (file !== root && !file.startsWith(`${root}${sep}`)) {
    notFound(response);
    return;
  }
  let info = await statOrNull(file);
  if (info?.isDirectory()) {
    if (!url.pathname.endsWith("/")) {
      response.writeHead(301, { location: `${url.pathname}/${url.search}` });
      response.end();
      return;
    }
    file = join(file, "index.html");
    info = await statOrNull(file);
  }
  if (info === null || !info.isFile()) {
    notFound(response);
    return;
  }
  const type = CONTENT_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
  response.writeHead(200, { "content-type": type, "content-length": info.size });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  const stream = createReadStream(file);
  stream.on("error", () => response.destroy());
  stream.pipe(response);
}

/**
 * Serve one folder on `127.0.0.1` at a free port. A folder that cannot be listened on
 * fails here with the folder named, before any browser opens.
 */
export async function serveFolder(directory: string): Promise<FolderServer> {
  const root = resolve(directory);
  const server = createServer((request, response) => {
    void serve(root, request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      response.end("server error\n");
    });
  });
  try {
    await new Promise<void>((resolveListening, rejectListening) => {
      const onError = (error: Error): void => rejectListening(error);
      server.once("error", onError);
      server.listen(0, LOOPBACK, () => {
        server.off("error", onError);
        resolveListening();
      });
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`the local server for --dir ${directory} could not start: ${detail}`);
  }
  const address = server.address();
  if (address === null || typeof address === "string") {
    server.close();
    throw new Error(`the local server for --dir ${directory} started without a port`);
  }
  return {
    url: `http://${LOOPBACK}:${address.port}`,
    close: () =>
      new Promise<void>((resolveClosed) => {
        server.close(() => resolveClosed());
        server.closeAllConnections();
      }),
  };
}
