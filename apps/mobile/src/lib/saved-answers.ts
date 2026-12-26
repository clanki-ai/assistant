import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import { Directory, File, Paths } from "expo-file-system";

import type { SavedAnswersStore } from "@clanki/client/saved";
import { log } from "@clanki/contracts/log";

/** iOS leaves these files out of backups, and may delete them when the phone is full. */
const folder = new Directory(Paths.cache, "answers");

const fileOf = (key: string) =>
  new File(
    folder,
    key.replaceAll(/[^\w-]/gu, (character) => `.${character.codePointAt(0)}.`),
  );

class FileFailed extends Data.TaggedError("FileFailed")<{ readonly cause: unknown }> {}

/** The app also works without these files, so it goes on when one cannot be read or written. */
const attempt = <A>(use: () => A) =>
  Effect.try({
    try: use,
    catch: (cause) => new FileFailed({ cause }),
  }).pipe(
    Effect.catch((error) => Effect.sync(() => log.warn("Could not use a saved answer", error))),
  );

export const savedAnswers: SavedAnswersStore = {
  read: (key) =>
    attempt((): unknown => {
      const file = fileOf(key);
      return file.exists ? JSON.parse(file.textSync()) : undefined;
    }),
  write: (key, answer) =>
    attempt(() => {
      folder.create({ intermediates: true, idempotent: true });
      // At once, so that nothing is written after `clear`.
      fileOf(key).writeSync(JSON.stringify(answer));
    }),
  clear: Effect.sync(() => {
    if (folder.exists) {
      folder.delete();
    }
  }),
};
