import * as Effect from "effect/Effect";

/**
 * What may happen to a call:
 *
 *   waiting ─ user approves ─▶ ready ─ starts ─▶ running ─▶ finished | failed
 *      ├───── user declines ─▶ denied
 *      └───── turn ends ─────▶ cancelled
 *
 * A `ready` call is also cancelled when the turn ends, and so is a `running` one whose tool did not
 * start yet. A tool that did start goes on to `finished` or `failed`.
 *
 * A tool that needs no approval starts at `ready`. Nothing goes back, so a call runs at most once.
 */
export type ToolCallState =
  | "waiting"
  | "ready"
  | "running"
  | "finished"
  | "failed"
  | "denied"
  | "cancelled";

export type ToolCallKey = { sessionId: string; callId: string };

export type ToolCallRecord = ToolCallKey & {
  name: string;
  input: unknown;
  state: ToolCallState;
  result?: string;
};

/** That it fails is unexpected, so no error is in the types. */
export type ToolCallStore = {
  /** Saves a new call. False when the session already has one with this id. */
  add: (call: ToolCallRecord) => Effect.Effect<boolean>;
  /** Changes the state in one atomic step. False when the call is not in the state `from`. */
  move: (
    key: ToolCallKey,
    from: ToolCallState,
    to: ToolCallState,
    result?: string,
  ) => Effect.Effect<boolean>;
};

/** Forgets everything when the process ends, so only for tests and scripts. */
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
