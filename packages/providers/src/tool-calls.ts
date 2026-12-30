import type * as Effect from "effect/Effect";

import type { QuestionStep, ToolCallStep } from "@clanki/contracts/chats/call-steps";
import type { ToolOrigin } from "@clanki/contracts/chats/tool-calls";

type ToolCallKey = { sessionId: string; callId: string };

type ToolCallRecord = ToolCallKey & {
  name: string;
  origin?: ToolOrigin;
  input: unknown;
  /** Where it begins. */
  state: "waiting" | "ready" | "finished";
  result?: string;
};

/** The gate for tools gets it without the steps of a question, so none of those can approve a call. */
export type ToolCallStore<Step extends [from: string, to: string] = ToolCallStep | QuestionStep> = {
  add: (call: ToolCallRecord) => Effect.Effect<boolean>;
  /** Must be one atomic step. False when the call is not in the state `from`. */
  move: (key: ToolCallKey, ...step: [...Step, result?: string]) => Effect.Effect<boolean>;
  /** For a web search, which is `finished` before it has any. */
  addSearchResults: (key: ToolCallKey, addresses: readonly string[]) => Effect.Effect<void>;
};
