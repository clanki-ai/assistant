import * as Effect from "effect/Effect";
import * as Schedule from "effect/Schedule";

import {
  mcpCheckApi,
  mcpServerApi,
  mcpServersApi,
  mcpServerSignInApi,
  mcpServerToolsApi,
  mcpSignInApi,
} from "@clanki/contracts/api/endpoints";
import type {
  AddMcpServer,
  McpServerRecord,
  McpSignInAnswer,
  McpSignInStep,
  McpToolApproval,
} from "@clanki/contracts/integrations/mcp";

import { defineQuery, invalidate, reload, update } from "../cache.ts";
import { allowTime, request } from "../request.ts";

/** Clanki waits for other servers before it answers. */
const SERVER_TIME = "2 minutes";

export const mcpServersQuery = defineQuery(() => ({ load: request(mcpServersApi, "GET") }));

export const reloadMcpServers = reload(mcpServersQuery());

export const refreshMcpServers = invalidate(mcpServersQuery());

/** Lets Clanki connect to every server, because only that shows whether the access has ended. */
export const checkMcpServers = request(mcpCheckApi, "POST").pipe(
  allowTime(SERVER_TIME),
  Effect.andThen(refreshMcpServers),
);

const showServer = (server: McpServerRecord) =>
  update(mcpServersQuery(), (servers) =>
    servers.some(({ id }) => id === server.id)
      ? servers.map((current) => (current.id === server.id ? server : current))
      : [...servers, server],
  );

const showStep = (step: McpSignInStep) =>
  step.type === "connected" ? showServer(step.server) : Effect.void;

export const addMcpServer = (server: AddMcpServer) =>
  request(mcpServersApi, "POST", { body: server }).pipe(
    allowTime(SERVER_TIME),
    Effect.tap(showStep),
  );

export const signInToMcpServer = (id: string) =>
  request(mcpServerSignInApi, "POST", { params: { id } }).pipe(
    allowTime(SERVER_TIME),
    Effect.tap(showStep),
  );

/** Ends when the user is back from the browser, or when the sign-in takes too long. */
export const waitForMcpSignIn = request(mcpSignInApi, "GET").pipe(
  allowTime("11 minutes"),
  Effect.tap(showServer),
);

/** For the phone, which loses the connection while the user is in another app. */
export const keepWaitingForMcpSignIn = waitForMcpSignIn.pipe(
  Effect.retry({
    while: ({ _tag }) => _tag === "Unreachable",
    schedule: Schedule.spaced("2 seconds"),
    times: 300,
  }),
);

/** For the phone, which gets the answer of the page itself. */
export const completeMcpSignIn = (answer: McpSignInAnswer) =>
  request(mcpSignInApi, "POST", { body: answer }).pipe(
    allowTime(SERVER_TIME),
    Effect.tap(showServer),
  );

export const cancelMcpSignIn = request(mcpSignInApi, "DELETE");

export const renameMcpServer = ({ id, name }: { id: string; name: string }) =>
  request(mcpServerApi, "PATCH", { params: { id }, body: { name } }).pipe(Effect.tap(showServer));

export const setMcpToolApproval = ({ id, ...body }: { id: string } & McpToolApproval) =>
  request(mcpServerToolsApi, "PATCH", { params: { id }, body }).pipe(Effect.tap(showServer));

export const disconnectMcpServer = Effect.fnUntraced(function* (id: string) {
  yield* request(mcpServerApi, "DELETE", { params: { id } });
  yield* update(mcpServersQuery(), (servers) => servers.filter((server) => server.id !== id));
});
