// WEQ-17: before the check can press Accept all on a live site it blocks outside requests.
// A live site is HTTPS, which reaches the gate as a CONNECT tunnel; the browser suite
// serves plain HTTP and never takes this path, so the tunnel is driven here directly.

import { expect, test } from "bun:test";
import { once } from "node:events";
import { type AddressInfo, connect, createServer, type Socket } from "node:net";
import { openPressGate } from "../src/press-gate.ts";

async function tunnel(gate: string, target: string): Promise<{ socket: Socket; answer: Promise<string> }> {
  const socket = connect(Number(new URL(gate).port), "127.0.0.1");
  socket.on("error", () => undefined);
  const answer = new Promise<string>((done) => {
    socket.once("data", (data) => done(String(data).split("\r\n")[0] ?? ""));
    socket.once("close", () => done("closed"));
  });
  await once(socket, "connect");
  socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
  return { socket, answer };
}

test("shutting drops the open tunnel to another origin and refuses the next, keeping the site's", async () => {
  const listen = async (): Promise<{ host: string; close: () => void }> => {
    const server = createServer((socket) => socket.on("error", () => undefined));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    return { host: `127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
  };
  const site = await listen();
  const other = await listen();
  const gate = await openPressGate(new URL(`https://${site.host}`));
  try {
    const before = await tunnel(gate.server, other.host);
    expect(await before.answer).toBe("HTTP/1.1 200 Connection Established");
    expect(gate.refused()).toBe(false);

    const dropped = once(before.socket, "close");
    gate.shut();
    await dropped;
    expect(await (await tunnel(gate.server, other.host)).answer).toBe("closed");
    expect(gate.refused()).toBe(true);

    const own = await tunnel(gate.server, site.host);
    expect(await own.answer).toBe("HTTP/1.1 200 Connection Established");
    own.socket.destroy();
  } finally {
    await gate.close();
    site.close();
    other.close();
  }
});
