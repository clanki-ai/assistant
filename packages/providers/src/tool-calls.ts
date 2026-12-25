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

export type ToolCallStore = {
  /** Saves a new call. False when the session already has one with this id. */
  add: (call: ToolCallRecord) => Promise<boolean>;
  /** Changes the state in one atomic step. False when the call is not in the state `from`. */
  move: (
    key: ToolCallKey,
    from: ToolCallState,
    to: ToolCallState,
    result?: string,
  ) => Promise<boolean>;
};

/** Forgets everything when the process ends, so only for tests and scripts. */
export class MemoryToolCallStore implements ToolCallStore {
  readonly calls = new Map<string, ToolCallRecord>();

  add(call: ToolCallRecord): Promise<boolean> {
    const key = keyOf(call);
    if (this.calls.has(key)) {
      return Promise.resolve(false);
    }
    this.calls.set(key, call);
    return Promise.resolve(true);
  }

  move(
    key: ToolCallKey,
    from: ToolCallState,
    to: ToolCallState,
    result?: string,
  ): Promise<boolean> {
    const call = this.calls.get(keyOf(key));
    if (call?.state !== from) {
      return Promise.resolve(false);
    }
    this.calls.set(keyOf(key), { ...call, state: to, ...(result === undefined ? {} : { result }) });
    return Promise.resolve(true);
  }
}

function keyOf({ sessionId, callId }: ToolCallKey) {
  return JSON.stringify([sessionId, callId]);
}
