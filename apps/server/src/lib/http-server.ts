import { once } from "node:events";
import type { Server as HttpServer } from "node:http";
import { createServer, type Server } from "node:net";

import { isEveryAddress } from "#/config/index.ts";
import { STOP_LIMITS } from "#/lib/stop-limits.ts";

/**
 * Lets a server on every address of this machine also listen on 127.0.0.1 itself, to which links
 * lead. Except on Linux, another program could otherwise do that and receive what is meant for this
 * server. Fails when one already does.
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

/**
 * Lets a server refuse new requests while it finishes the ones it has. It keeps listening, because
 * another program could take a port that is free before the process has ended.
 */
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
    /** The answer to a request that came too late, or null. */
    refuse: () =>
      isDraining
        ? new Response("Clanki is stopping.", { status: 503, headers: { connection: "close" } })
        : null,
    /** Resolves when the requests are finished, or take too long. */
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
