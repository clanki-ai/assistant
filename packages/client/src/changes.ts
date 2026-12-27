import type { ChangeEvent } from "@clanki/contracts/topics";

import type { QueryState } from "./cache.ts";

export type Changes = {
  /** Another number means that changes may have been missed. Zero until the server tells them. */
  readonly connection: number;
  /** How often each topic changed. */
  readonly counts: ReadonlyMap<string, number>;
};

export const NO_CHANGES: Changes = { connection: 0, counts: new Map() };

export function applyChange({ connection, counts }: Changes, event: ChangeEvent): Changes {
  if (event.type === "following") {
    return { connection: connection + 1, counts };
  }
  const next = new Map(counts);
  for (const topic of event.topics) {
    next.set(topic, (next.get(topic) ?? 0) + 1);
  }
  return { connection, counts: next };
}

/** Or cannot, for now. */
export const isFollowing = ({ data, error }: QueryState<Changes>) =>
  error !== null || (data !== undefined && data.connection > 0);

/** Without `topics`, any change counts. So does losing the connection, which hides changes. */
export function mayHaveChanged(
  before: QueryState<Changes>,
  now: QueryState<Changes>,
  topics: readonly string[] | undefined,
): boolean {
  return (
    (before.error === null) !== (now.error === null) ||
    before.data?.connection !== now.data?.connection ||
    (topics
      ? topics.some((topic) => before.data?.counts.get(topic) !== now.data?.counts.get(topic))
      : before.data !== now.data)
  );
}
