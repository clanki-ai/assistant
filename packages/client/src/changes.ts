import type { ChangeEvent } from "@clanki/contracts/topics";

import type { QueryState } from "./cache.ts";

export type Changes = {
  /** Another number means that changes may have been missed. Zero until the server tells them. */
  readonly connection: number;
  /** How often each topic changed. */
  readonly counts: ReadonlyMap<string, number>;
  /** The number that the server gave the last one. `Infinity` when it gives none. */
  readonly last: number;
};

export const NO_CHANGES: Changes = { connection: 0, counts: new Map(), last: 0 };

export function applyChange({ connection, counts, last }: Changes, event: ChangeEvent): Changes {
  if (event.type === "following") {
    return { connection: connection + 1, counts, last };
  }
  const next = new Map(counts);
  for (const topic of event.topics) {
    next.set(topic, (next.get(topic) ?? 0) + 1);
  }
  return { connection, counts: next, last: event.change ?? Infinity };
}

/** Or cannot, for now. */
export const isFollowing = ({ data, error }: QueryState<Changes>) =>
  error !== null || (data !== undefined && data.connection > 0);

const isSameConnection = (before: QueryState<Changes>, now: QueryState<Changes>) =>
  (before.error === null) === (now.error === null) &&
  before.data?.connection === now.data?.connection;

/** The number of the last change. `Infinity` when others may have been missed, or it is unknown. */
export const getLastChange = (before: QueryState<Changes>, now: QueryState<Changes>): number =>
  isSameConnection(before, now) && now.data ? now.data.last : Infinity;

/** Without `topics`, any change counts. So does losing the connection, which hides changes. */
export function mayHaveChanged(
  before: QueryState<Changes>,
  now: QueryState<Changes>,
  topics: readonly string[] | undefined,
): boolean {
  return (
    !isSameConnection(before, now) ||
    (topics
      ? topics.some((topic) => before.data?.counts.get(topic) !== now.data?.counts.get(topic))
      : before.data !== now.data)
  );
}
