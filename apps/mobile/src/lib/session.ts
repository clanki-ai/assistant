import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";

import type { Connection, SessionEnd } from "@clanki/client/platform";
import { parseJsonRecord, parseOrNull } from "@clanki/contracts/parse";

const KEY = "session";
/** Never leaves this phone, also not in a backup. */
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** Together, so that a token cannot go to another server than the one it is of. */
const sessionSchema = Schema.Struct({ origin: Schema.String, token: Schema.String });
export type Session = typeof sessionSchema.Type;

type Notice = { title: string; error: Error | string };

/** Null when this phone is not connected. */
let session: Session | null = null;
/** Why it is not, when the user did not ask for that. */
let notice: Notice | null = null;

export const getSession = () => session;
export const getNotice = () => notice;

/** Once, when the app starts. */
export function readSession(): void {
  try {
    // iOS keeps the keychain of an app that was deleted, but not its files.
    const marker = new File(Paths.document, "installed");
    if (!marker.exists) {
      SecureStore.setItem(KEY, "", OPTIONS);
      marker.create();
    }
    session = parseOrNull(sessionSchema, parseJsonRecord(SecureStore.getItem(KEY) ?? ""));
  } catch (error) {
    notice = {
      title: "Could not read the saved connection",
      error: error instanceof Error ? error : "The keychain of this phone did not open.",
    };
  }
}

export const keepSession = (connection: Connection) =>
  Effect.sync(() => {
    if (connection.type === "token" && connection.token !== null) {
      const { origin, token } = connection;
      session = { origin, token };
      SecureStore.setItem(KEY, JSON.stringify(session), OPTIONS);
    }
  });

export const forgetSession = Effect.fnUntraced(function* (reason: SessionEnd) {
  yield* Effect.promise(() => SecureStore.deleteItemAsync(KEY));
  // Several requests can find out.
  if (session) {
    const { host } = new URL(session.origin);
    session = null;
    notice =
      reason === "refused"
        ? {
            title: "This phone is no longer connected",
            error: `It was removed from ${host}, or not used for 30 days. Connect it again to go on.`,
          }
        : null;
  }
});
