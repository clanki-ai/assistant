import * as Effect from "effect/Effect";

import { changesApi } from "@clanki/contracts/api/endpoints";
import { changeEventSchema } from "@clanki/contracts/topics";

import { defineQuery } from "../cache.ts";
import { applyChange, type Changes, NO_CHANGES } from "../changes.ts";
import { requestEvents } from "../request.ts";

/** One connection for all that follow, which ends with the last of them. */
export const changesQuery = defineQuery(() => ({
  load: (current: Changes | undefined) => Effect.succeed(current ?? NO_CHANGES),
  live: {
    isNeeded: () => true,
    follow: (change) =>
      requestEvents(changesApi.path, changeEventSchema, (event) =>
        change((changes) => applyChange(changes, event)),
      ),
  },
}));
