import { once } from "node:events";
import type { Server as HttpServer } from "node:http";
import { createServer, type Server } from "node:net";

import { isEveryAddress } from "#/config/index.ts";
import { STOP_LIMITS } from "#/lib/stop-limits.ts";

/**
 * Links lead to 127.0.0.1. Except on Linux, another program could listen there next to a server on
 * every address, and receive what is meant for this one.
 */
export async function claimLoopback(
  server: HttpServer,
  { host, port }: { host: string; port: number },
): Promise<Server | null> {
  if (!isEveryAddress(host) || process.platform === "linux") {
    return null;
  }
  // As an HTTP server does it.
  const loopback = createServer({ allowHalfOpen: true, noDelay: true }, (socket) => {
    server.emit("connection", socket);
  });
  await once(loopback.listen(port, "127.0.0.1"), "listening");
  return loopback;
}

/** Keeps listening, because another program could take a free port before the process has ended. */
export function createDrain(server: HttpServer) {
  const responses = new Set<object>();
  let isDraining = false;
  let finish: (() => void) | undefined;
  server.prependListener("request", (_request, response) => {
    if (isDraining) {
      return;
    }
    responses.add(response);
    response.once("close", () => {
      responses.delete(response);
      if (isDraining && responses.size === 0) {
        finish?.();
      }
    });
  });

  return {
    refuse: () =>
      isDraining
        ? new Response("Clanki is stopping.", { status: 503, headers: { connection: "close" } })
        : null,
    drain: async () => {
      isDraining = true;
      if (responses.size > 0) {
        await new Promise<void>((resolve) => {
          finish = resolve;
          setTimeout(resolve, STOP_LIMITS.requests);
        });
      }
    },
  };
}
