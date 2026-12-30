import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import { Directory, File, Paths } from "expo-file-system";

import type { SavedAnswersStore } from "@clanki/client/saved";
import { log } from "@clanki/contracts/log";

/** iOS leaves these files out of backups, and may delete them when the phone is full. */
const all = new Directory(Paths.cache, "answers");

export function deleteAllAnswers(): void {
  if (all.exists) {
    all.delete();
  }
}

const nameOf = (key: string) =>
  key.replaceAll(/[^\w-]/gu, (character) => `.${character.codePointAt(0)}.`);

class FileFailed extends Data.TaggedError("FileFailed")<{ readonly cause: unknown }> {}

/** The app also works without these files. */
const attempt = <A>(use: () => A) =>
  Effect.try({
    try: use,
    catch: (cause) => new FileFailed({ cause }),
  }).pipe(
    Effect.catch((error) => Effect.sync(() => log.warn("Could not use a saved answer", error))),
  );

/** Of one connection, so that ending it leaves those of the others. */
export function makeSavedAnswers(connectionId: string): SavedAnswersStore {
  const folder = new Directory(all, connectionId);
  return {
    read: (key) =>
      attempt((): unknown => {
        const file = new File(folder, nameOf(key));
        return file.exists ? JSON.parse(file.textSync()) : undefined;
      }),
    write: (key, answer) =>
      attempt(() => {
        folder.create({ intermediates: true, idempotent: true });
        // At once, so that nothing is written after `clear`.
        new File(folder, nameOf(key)).writeSync(JSON.stringify(answer));
      }),
    clear: Effect.sync(() => {
      if (folder.exists) {
        folder.delete();
      }
    }),
  };
}
