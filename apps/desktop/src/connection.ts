import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { makeClient } from "@clanki/client/client";
import { checkSession, openSession } from "@clanki/client/data/session";
import { isClientError, Refused, SessionEnded } from "@clanki/client/errors";
import type { PairingLink } from "@clanki/client/pairing-link";
import { Platform, type ServerSession, serverSessionSchema } from "@clanki/client/platform";
import { makeRelay, type OpenSocket } from "@clanki/client/relay";
import { mcpServersApi, mcpSignInApi } from "@clanki/contracts/api/endpoints";
import { API_VERSION } from "@clanki/contracts/api/schemas";
import { MCP_RETURN_PORT_HEADER } from "@clanki/contracts/integrations/mcp";
import { log } from "@clanki/contracts/log";
import { parseJsonRecord, parseUnknown } from "@clanki/contracts/parse";

import { createMcpReturn } from "./mcp-return.ts";

export type Problem = { title: string; message: string };

/** Where the session is kept, encrypted. */
export type Vault = {
  exists: () => boolean;
  load: () => Promise<string>;
  save: (text: string) => Promise<void>;
  remove: () => void;
};

type ConnectionOptions = {
  vault: Vault;
  openSocket: OpenSocket;
  /** The server or the relay refused this computer, which trying again does not solve. */
  onRefused: (problem: Problem) => void;
};

type RequestOptions = {
  method: string;
  headers?: Record<string, string>;
  body?: Uint8Array<ArrayBuffer>;
  signal?: AbortSignal;
};

const LEAVE_TIMEOUT_MS = 5_000;

/** Nothing else goes through, so the page cannot bring its own `authorization`. */
const REQUEST_HEADERS = ["accept", "content-type"];
/** Without the encoding and the length, because the body is decoded already. */
const RESPONSE_HEADERS = ["content-type", "cache-control", "x-content-type-options"];

const pick = (headers: Headers, names: string[]) =>
  Object.fromEntries(
    names.flatMap((name) => {
      const value = headers.get(name);
      return value === null ? [] : [[name, value]];
    }),
  );

const UPDATE_SERVER: Problem = {
  title: "Your Clanki is older than this app",
  message: "Update Clanki on the computer that runs it, and try again.",
};
const UPDATE_APP: Problem = {
  title: "This app is older than your Clanki",
  message: "Update the app on this computer, and try again.",
};

function toProblem(error: unknown): Problem {
  if (error instanceof SessionEnded) {
    return {
      title: "This computer is no longer connected",
      message:
        "It was signed out, removed on another device, or not used for 30 days. Connect it again with a new link.",
    };
  }
  if (error instanceof Refused && error.code === "relay_refused") {
    return {
      title: "Connect does not let this computer in",
      message: "It was probably removed on another device. Connect it again with a new link.",
    };
  }
  if (!isClientError(error)) {
    log.error(error);
  }
  return {
    title: "Could not reach your Clanki",
    message: isClientError(error) ? error.message : "Something went wrong in Clanki.",
  };
}

/** The connection to a server on another computer. Only the main process has it, never the window. */
export function createConnection({ vault, openSocket, onRefused }: ConnectionOptions) {
  let session: ServerSession | null = null;
  const relay = makeRelay(openSocket);
  const mcpReturn = createMcpReturn((answer) =>
    session
      ? send(session, mcpSignInApi.path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: new TextEncoder().encode(JSON.stringify(answer)),
        })
      : Promise.reject(new SessionEnded()),
  );

  const client = makeClient(
    Layer.succeed(Platform, {
      connection: Effect.suspend(() =>
        session ? Effect.succeed(session) : Effect.fail(new SessionEnded()),
      ),
      keep: (opened) =>
        Effect.promise(async () => {
          await vault.save(JSON.stringify(opened));
          session = opened;
        }),
      // Stays until the user chooses, or the next start would show the empty data of this computer.
      forget: () => Effect.void,
      timeout: "10 seconds",
      unreachable: ({ type }) =>
        type === "relay"
          ? "Check that this computer is online, and that the computer with Clanki is on and online."
          : "Check that this computer can reach the one with Clanki, for example that Tailscale is connected on both, and that Clanki is running there.",
      relay,
      reportError: (error) => log.error(error),
    }),
  );

  const send = async (
    { token, ...server }: ServerSession,
    path: string,
    { headers, ...options }: RequestOptions,
  ) => {
    const withToken = { ...options, headers: { ...headers, authorization: `Bearer ${token}` } };
    if (server.type === "relay") {
      const request = await client.run(relay.tunnelTo(server));
      return request(path, withToken);
    }
    // `redirect` keeps the token with this server.
    return fetch(`${server.origin}${path}`, { ...withToken, redirect: "error" });
  };

  /** Ends a session on its server, which then also closes the tunnel, if that can be reached. */
  const leave = async (left: ServerSession) => {
    const signal = AbortSignal.timeout(LEAVE_TIMEOUT_MS);
    await send(left, "/api/session", { method: "DELETE", signal }).catch(() => undefined);
  };

  return {
    exists: vault.exists,

    /**
     * Uses the link and remembers the server. Gives what ends the session on the previous one, to
     * await before `check()`: there is only one tunnel at a time.
     */
    async open({ server, token }: PairingLink): Promise<() => Promise<void>> {
      const previous = session;
      try {
        await client.run(openSession({ link: token, app: "a computer" }, server));
      } catch (error) {
        // A server from before this mode does not know the name of this app.
        throw error instanceof Refused && error.code === "validation_error"
          ? new Error(`${UPDATE_SERVER.title}. ${UPDATE_SERVER.message}`, { cause: error })
          : new Error(toProblem(error).message, { cause: error });
      }
      return async () => {
        if (previous) {
          await leave(previous);
        }
      };
    },

    /** Null when the window can use the server. */
    async check(): Promise<Problem | null> {
      try {
        session ??= parseUnknown(
          serverSessionSchema,
          parseJsonRecord(await vault.load()),
          "The saved connection is not readable",
        );
      } catch (error) {
        log.error(error);
        return {
          title: "Could not read the saved connection",
          message: "This computer could not open your saved sign-in. Try again, or use a new link.",
        };
      }
      try {
        const info = await client.run(checkSession);
        if (!info) {
          return toProblem(new SessionEnded());
        }
        const { apiVersion = 0 } = info;
        if (apiVersion !== API_VERSION) {
          return apiVersion < API_VERSION ? UPDATE_SERVER : UPDATE_APP;
        }
        return null;
      } catch (error) {
        return toProblem(error);
      }
    },

    /** Passes a request of the window on. Its address only counts for the path. */
    async answer(request: Request): Promise<Response> {
      if (!session) {
        return Response.error();
      }
      const { pathname, search } = new URL(request.url);
      try {
        const { status, headers, body } = await send(session, `${pathname}${search}`, {
          method: request.method,
          headers: {
            ...pick(request.headers, REQUEST_HEADERS),
            // Each of these can begin a sign-in, which then returns to this computer.
            ...(request.method === "POST" && pathname.startsWith(mcpServersApi.path)
              ? { [MCP_RETURN_PORT_HEADER]: String(await mcpReturn.getPort()) }
              : {}),
          },
          ...(request.body ? { body: new Uint8Array(await request.arrayBuffer()) } : {}),
          signal: request.signal,
        });
        if (status === 401) {
          onRefused(toProblem(new SessionEnded()));
        }
        return new Response(body, { status, headers: pick(headers, RESPONSE_HEADERS) });
      } catch (error) {
        if (error instanceof Refused) {
          onRefused(toProblem(error));
        }
        // The page takes it for a server that does not answer, and tries again where it can.
        return Response.error();
      }
    },

    forget(): void {
      if (session) {
        void leave(session);
      }
      session = null;
      vault.remove();
    },
  };
}
