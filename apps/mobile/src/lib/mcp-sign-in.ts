import * as Effect from "effect/Effect";
import { openAuthSessionAsync } from "expo-web-browser";
import { Platform } from "react-native";

import {
  addMcpServer,
  completeMcpSignIn,
  keepWaitingForMcpSignIn,
  signInToMcpServer,
} from "@clanki/client/data/mcp-servers";
import { MCP_RETURN_URL } from "@clanki/contracts/connect/account";
import { mcpCatalog } from "@clanki/contracts/integrations/mcp-catalog";
import { mcpSignInAnswerSchema, type McpSignInStep } from "@clanki/contracts/integrations/mcp";
import { parseOrNull } from "@clanki/contracts/parse";

export const ON_COMPUTER = "open the Clanki app on the computer that it runs on.";

/** Older versions of iOS cannot give an https address to an app. A sign-in with a code needs none. */
export const canSignInHere = (catalogId: string | null) =>
  Number.parseFloat(String(Platform.Version)) >= 17.4 ||
  mcpCatalog.some(({ id, app }) => id === catalogId && app !== undefined);

export type SignInCode = Extract<McpSignInStep, { type: "code" }>;
/** Gets null once the code is of no use any more. */
type ShowCode = (code: SignInCode | null) => void;

/** Gives whether the server is connected, because the user can also close the page. */
const follow = Effect.fnUntraced(function* (step: McpSignInStep, showCode: ShowCode) {
  if (step.type === "connected") {
    return true;
  }
  if (step.type === "code") {
    showCode(step);
    yield* Effect.ensuring(
      keepWaitingForMcpSignIn,
      Effect.sync(() => showCode(null)),
    );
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

export const connectMcpServer = (catalogId: string) => (showCode: ShowCode) =>
  Effect.flatMap(addMcpServer({ catalogId }), (step) => follow(step, showCode));

export const signInAgain = (id: string) => (showCode: ShowCode) =>
  Effect.flatMap(signInToMcpServer(id), (step) => follow(step, showCode));
