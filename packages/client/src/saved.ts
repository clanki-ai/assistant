import * as Context from "effect/Context";
import * as Effect from "effect/Effect";

/**
 * Where answers of the server stay when the app closes. For now nowhere: nothing calls `read` and
 * `write` yet, and `docs/architecture/client.md` says where they go. `clear` is called already, so
 * that signing out can never leave the owner's data behind.
 */
export type SavedAnswersStore = {
  /** What was saved under the key of a query. Unknown, because an older version can have saved it. */
  readonly read: (key: string) => Effect.Effect<unknown>;
  readonly write: (key: string, answer: unknown) => Effect.Effect<void>;
  readonly clear: Effect.Effect<void>;
};

export const SavedAnswers = Context.Reference<SavedAnswersStore>("@clanki/client/SavedAnswers", {
  defaultValue: () => ({
    read: () => Effect.succeed(null),
    write: () => Effect.void,
    clear: Effect.void,
  }),
});
