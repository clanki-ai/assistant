import type * as Effect from "effect/Effect";

import type { ToolCallPart, ToolOrigin } from "@clanki/contracts/chats/tool-calls";

/** Nothing goes back to an earlier state, so a call runs at most once. */
export type ToolCallState = ToolCallPart["state"];

type ToolCallKey = { sessionId: string; callId: string };

type ToolCallRecord = ToolCallKey & {
  name: string;
  origin?: ToolOrigin;
  input: unknown;
  state: ToolCallState;
  result?: string;
};

export type ToolCallStore = {
  add: (call: ToolCallRecord) => Effect.Effect<boolean>;
  /** Must be one atomic step. False when the call is not in the state `from`. */
  move: (
    key: ToolCallKey,
    from: ToolCallState,
    to: ToolCallState,
    result?: string,
  ) => Effect.Effect<boolean>;
};
