// The only way out for a browser context that will press something: a local proxy that
// stops connecting to other origins once shut. Request routing does not see what a page
// sends while it unloads, so the block has to sit on the connection.

import { createServer, request as httpRequest } from "node:http";
import { type AddressInfo, connect } from "node:net";

export interface PressGate {
  /** The proxy address for the context. */
  readonly server: string;
  /** Drops every open connection to another origin and refuses new ones. */
  shut(): void;
  /** True once a connection to another origin was dropped or refused. */
  refused(): boolean;
  close(): Promise<void>;
}

interface Droppable {
  destroy(): unknown;
}

export async function openPressGate(site: URL): Promise<PressGate> {
  const sitePort = Number(site.port || (site.protocol === "https:" ? 443 : 80));
  const isOutside = (hostname: string, port: number): boolean => hostname !== site.hostname || port !== sitePort;
  const outside = new Set<Droppable>();
  const open = new Set<Droppable>();
  let isShut = false;
  let hasRefused = false;
  const track = (connection: Droppable & { once(event: "close", listener: () => void): unknown }, external: boolean): void => {
    open.add(connection);
    if (external) outside.add(connection);
    connection.once("close", () => {
      open.delete(connection);
      outside.delete(connection);
    });
  };
  const refuse = (connection: Droppable): void => {
    hasRefused = true;
    connection.destroy();
  };

  const proxy = createServer((incoming, outgoing) => {
    const url = new URL(incoming.url ?? "");
    const external = isOutside(url.hostname, Number(url.port || 80));
    if (isShut && external) return refuse(incoming.socket);
    const upstream = httpRequest(url, { method: incoming.method, headers: incoming.headers }, (answer) => {
      outgoing.writeHead(answer.statusCode ?? 502, answer.rawHeaders);
      answer.pipe(outgoing);
    });
    upstream.on("error", () => outgoing.destroy());
    track(upstream, external);
    incoming.pipe(upstream);
  });
  // HTTPS and WebSockets arrive as tunnels, which carry many requests each.
  proxy.on("connect", (incoming, client, head) => {
    const target = new URL(`https://${incoming.url ?? ""}`);
    const port = Number(target.port || 443);
    const external = isOutside(target.hostname, port);
    client.on("error", () => client.destroy());
    if (isShut && external) return refuse(client);
    const upstream = connect(port, target.hostname.replace(/^\[|\]$/g, ""), () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on("error", () => client.destroy());
    client.once("close", () => upstream.destroy());
    track(upstream, external);
    track(client, external);
  });
  await new Promise<void>((done) => proxy.listen(0, "127.0.0.1", done));

  return {
    server: `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`,
    shut: () => {
      isShut = true;
      for (const connection of outside) refuse(connection);
    },
    refused: () => hasRefused,
    close: async () => {
      for (const connection of open) connection.destroy();
      proxy.closeAllConnections();
      await new Promise<void>((done) => proxy.close(() => done()));
    },
  };
}
