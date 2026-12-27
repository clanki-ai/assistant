import * as Effect from "effect/Effect";

import type { ToolCallPart, ToolOrigin } from "@clanki/contracts/chats/types";

/** Nothing goes back to an earlier state, so a call runs at most once. */
export type ToolCallState = ToolCallPart["state"];

export type ToolCallKey = { sessionId: string; callId: string };

export type ToolCallRecord = ToolCallKey & {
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

/** Only for tests and scripts, because it forgets everything when the process ends. */
export class MemoryToolCallStore implements ToolCallStore {
  readonly calls = new Map<string, ToolCallRecord>();

  add(call: ToolCallRecord): Effect.Effect<boolean> {
    return Effect.sync(() => {
      const key = keyOf(call);
      if (this.calls.has(key)) {
        return false;
      }
      this.calls.set(key, call);
      return true;
    });
  }

  move(
    key: ToolCallKey,
    from: ToolCallState,
    to: ToolCallState,
    result?: string,
  ): Effect.Effect<boolean> {
    return Effect.sync(() => {
      const call = this.calls.get(keyOf(key));
      if (call?.state !== from) {
        return false;
      }
      this.calls.set(keyOf(key), {
        ...call,
        state: to,
        ...(result === undefined ? {} : { result }),
      });
      return true;
    });
  }
}

function keyOf({ sessionId, callId }: ToolCallKey) {
  return JSON.stringify([sessionId, callId]);
}
