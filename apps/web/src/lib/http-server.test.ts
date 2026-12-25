import { once } from "node:events";
import { createServer, type Server, type ServerResponse } from "node:http";
import {
  createServer as createSocketServer,
  type AddressInfo,
  type Server as NetServer,
} from "node:net";

import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { claimLoopback, createDrain } from "./http-server.ts";

let server: Server;
const others: NetServer[] = [];

beforeEach(() => {
  server = createServer((_request, response) => {
    response.end("ours");
  });
});
afterEach(() => {
  server.closeAllConnections();
  for (const open of [server, ...others.splice(0)]) {
    open.close();
  }
});

async function listen(target: NetServer, host: string, port = 0): Promise<number> {
  await once(target.listen(port, host), "listening");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it listens on a port
  return (target.address() as AddressInfo).port;
}

function createOther(): NetServer {
  const other = createSocketServer();
  others.push(other);
  return other;
}

it.each(["0.0.0.0", "::"])("lets no program take 127.0.0.1 from a server on %s", async (host) => {
  const port = await listen(server, host);
  const loopback = await claimLoopback(server, { host, port });
  if (loopback) {
    others.push(loopback);
  }

  await expect(listen(createOther(), "127.0.0.1", port)).rejects.toThrow("EADDRINUSE");
  expect(await (await fetch(`http://127.0.0.1:${port}`)).text()).toBe("ours");
});

it("does not start next to a program that has 127.0.0.1", async () => {
  const port = await listen(createOther(), "127.0.0.1");

  // On Linux, the first of these fails already.
  const start = async () => {
    await listen(server, "0.0.0.0", port);
    await claimLoopback(server, { host: "0.0.0.0", port });
  };
  await expect(start()).rejects.toThrow("EADDRINUSE");
});

it("finishes the requests it has while it refuses others", async () => {
  let pending: ServerResponse | undefined;
  server = createServer((_request, response) => {
    // oxlint-disable-next-line eslint/no-use-before-define -- a drain needs the server, which gets requests later
    if (drain.refuse()) {
      response.writeHead(503).end();
    } else {
      pending = response;
    }
  });
  const drain = createDrain(server);
  const url = `http://127.0.0.1:${await listen(server, "127.0.0.1")}`;
  const first = fetch(url);
  await vi.waitFor(() => expect(pending).toBeDefined());

  const onDrained = vi.fn<() => void>();
  const drained = drain.drain().then(onDrained);
  expect((await fetch(url)).status).toBe(503);
  expect(onDrained).not.toHaveBeenCalled();

  pending?.end("done");
  expect(await (await first).text()).toBe("done");
  await drained;
  expect((await fetch(url)).status).toBe(503);
});
