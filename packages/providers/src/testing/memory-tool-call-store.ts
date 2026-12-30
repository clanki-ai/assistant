import * as Effect from "effect/Effect";

import type { ToolCallStore } from "../tool-calls.ts";

type ToolCallState = Parameters<ToolCallStore["move"]>[1 | 2];
type ToolCallRecord = Omit<Parameters<ToolCallStore["add"]>[0], "state"> & { state: ToolCallState };
type ToolCallKey = Parameters<ToolCallStore["move"]>[0];

/** It forgets everything when the process ends. */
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

  addSearchResults(key: ToolCallKey, addresses: readonly string[]): Effect.Effect<void> {
    return Effect.sync(() => {
      const call = this.calls.get(keyOf(key));
      if (call) {
        this.calls.set(keyOf(key), { ...call, result: addresses.join("\n") });
      }
    });
  }
}

function keyOf({ sessionId, callId }: ToolCallKey) {
  return JSON.stringify([sessionId, callId]);
}
