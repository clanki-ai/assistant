import * as Effect from "effect/Effect";
import { openAuthSessionAsync } from "expo-web-browser";
import { Platform } from "react-native";

import {
  addMcpServer,
  completeMcpSignIn,
  signInToMcpServer,
} from "@clanki/client/data/mcp-servers";
import { MCP_RETURN_URL } from "@clanki/contracts/connect/account";
import { mcpSignInAnswerSchema, type McpSignInStep } from "@clanki/contracts/integrations/mcp";
import { parseOrNull } from "@clanki/contracts/parse";

/** Older versions of iOS cannot give an https address to an app. */
export const canSignInHere = Number.parseFloat(String(Platform.Version)) >= 17.4;

/** Gives whether the server is connected, because the user can also close the page. */
const follow = Effect.fnUntraced(function* (step: McpSignInStep) {
  if (step.type === "connected") {
    return true;
  }
  const result = yield* Effect.promise(() =>
    openAuthSessionAsync(step.url, MCP_RETURN_URL, { preferUniversalLinks: true }),
  );
  if (result.type !== "success") {
    return false;
  }
  const { searchParams } = new URL(result.url);
  const answer = parseOrNull(mcpSignInAnswerSchema, Object.fromEntries(searchParams));
  if (!answer) {
    return false;
  }
  yield* completeMcpSignIn(answer);
  return true;
});

export const connectMcpServer = (catalogId: string) =>
  Effect.flatMap(addMcpServer({ catalogId }), follow);

export const signInAgain = (id: string) => Effect.flatMap(signInToMcpServer(id), follow);
