import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { File, Paths } from "expo-file-system";
import { unregisterForNotificationsAsync } from "expo-notifications";
import * as SecureStore from "expo-secure-store";

import type { ServerSession, SessionEnd } from "@clanki/client/platform";
import { parseJsonRecord, parseOrNull } from "@clanki/contracts/parse";
import { withDefault } from "@clanki/contracts/schema";
import { getServerName } from "#/lib/server-name.ts";

const KEY = "session";
/** Never leaves this phone, also not in a backup. */
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

const { String: text } = Schema;
const sessionSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("relay"),
    relay: text,
    serverId: text,
    serverKey: text,
    deviceToken: text,
    token: text,
  }),
  // Without a type when an older version of the app saved it.
  Schema.Struct({ type: withDefault(Schema.Literal("token"), "token"), origin: text, token: text }),
]);

type Notice = { title: string; error: Error | string };

let session: ServerSession | null = null;
let notice: Notice | null = null;

export const getSession = () => session;
export const getNotice = () => notice;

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

export const keepSession = (opened: ServerSession) =>
  Effect.sync(() => {
    session = opened;
    SecureStore.setItem(KEY, JSON.stringify(session), OPTIONS);
  });

export const forgetSession = Effect.fnUntraced(function* (reason: SessionEnd) {
  yield* Effect.promise(() => SecureStore.deleteItemAsync(KEY));
  // The server cannot always be told, and must not reach this phone any more.
  yield* Effect.promise(() => unregisterForNotificationsAsync());
  // Several requests can find out, and only the first knows the server.
  if (session) {
    const name = getServerName(session);
    session = null;
    notice =
      reason === "refused"
        ? {
            title: "This phone is no longer connected",
            error: `It was removed from ${name}, or not used for 30 days. Connect it again to go on.`,
          }
        : null;
  }
});
