import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Queue from "effect/Queue";

import { type ChangeEvent, type Topic, topics } from "@clanki/contracts/topics";
import { followChanges } from "@clanki/db/changes";
import { listEntities } from "@clanki/ontology/entities";
import type { Reach } from "@clanki/ontology/reach";

import { listAppsInReach } from "./apps.ts";

/** What can change which tables and apps a space has, or what they are called. */
const LISTS = new Set<string>([topics.entities, topics.apps, topics.spaces]);

const look = (reach: Reach) =>
  Effect.all({ tables: listEntities(reach), apps: listAppsInReach(reach) });
type Look = Effect.Success<ReturnType<typeof look>>;

const getTopics = ({ tables, apps }: Look): Topic[] => [
  ...tables.map(({ name }) => topics.rows(name)),
  ...apps.map(({ slug }) => topics.app(slug)),
];

/** Of all that changed, what a guest may hear who saw `before` and can now see `now`. */
function selectTopics(changed: readonly string[], before: Look, now: Look): Topic[] {
  const [known, visible] = [new Set(getTopics(before)), new Set(getTopics(now))];
  return [
    ...(Equal.equals(before.tables, now.tables) ? [] : [topics.entities]),
    ...(Equal.equals(before.apps, now.apps) ? [] : [topics.apps]),
    // Also what came into the space or left it, because an app can be showing it.
    ...[...new Set([...known, ...visible])].filter(
      (topic) => changed.includes(topic) || !known.has(topic) || !visible.has(topic),
    ),
  ];
}

/**
 * Like `followChanges()`, but tells nothing of what is outside the space: not the names of tables,
 * apps and chats, not that one of them changed, and not the number of the change, which counts all.
 */
export const followSpaceChanges = Effect.fnUntraced(function* (
  reach: Reach,
  send: (event: ChangeEvent) => void,
) {
  const events = yield* Queue.unbounded<ChangeEvent>();
  const tell = Effect.gen(function* () {
    // The first event says that all later changes come here, so none is missed after this look.
    yield* Queue.take(events);
    let seen = yield* look(reach);
    send({ type: "following" });
    for (;;) {
      const event = yield* Queue.take(events);
      const changed = event.type === "changed" ? event.topics : [];
      const now = changed.some((topic) => LISTS.has(topic)) ? yield* look(reach) : seen;
      const told = selectTopics(changed, seen, now);
      seen = now;
      if (told.length > 0) {
        send({ type: "changed", topics: told });
      }
    }
  });
  return yield* Effect.raceFirst(
    followChanges((event) => {
      Queue.offerUnsafe(events, event);
    }),
    tell,
  );
});
