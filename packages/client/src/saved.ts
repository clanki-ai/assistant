import * as Context from "effect/Context";
import * as Effect from "effect/Effect";

/**
 * Where the data of queries with `saved` stays when the app closes. By default nowhere. The phone app
 * has files for it.
 */
export type SavedAnswersStore = {
  /** What was saved under the key, or undefined. An older version of the app can have saved it. */
  readonly read: (key: string) => Effect.Effect<unknown>;
  /** `answer` can go into JSON. */
  readonly write: (key: string, answer: unknown) => Effect.Effect<void>;
  /** Whenever the session ends, so that signing out never leaves the owner's data behind. */
  readonly clear: Effect.Effect<void>;
};

export const SavedAnswers = Context.Reference<SavedAnswersStore>("@clanki/client/SavedAnswers", {
  defaultValue: () => ({
    read: () => Effect.void,
    write: () => Effect.void,
    clear: Effect.void,
  }),
});
