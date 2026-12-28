import * as Effect from "effect/Effect";
import { File, Paths } from "expo-file-system";
import { unregisterForNotificationsAsync } from "expo-notifications";
import * as SecureStore from "expo-secure-store";

import {
  getSpace,
  type ServerSession,
  serverSessionSchema,
  type SessionEnd,
} from "@clanki/client/platform";
import { log } from "@clanki/contracts/log";
import { parseJsonRecord, parseOrNull } from "@clanki/contracts/parse";
import { clearAppsWidget } from "#/lib/apps-widget.ts";
import { getServerName } from "#/lib/server-name.ts";

const KEY = "session";
/** Never leaves this phone, also not in a backup. */
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

type Notice = { title: string; error: string; isForGuest?: boolean };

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
    const saved = parseJsonRecord(SecureStore.getItem(KEY) ?? "");
    // Without a type when an older version of the app saved it.
    session = parseOrNull(serverSessionSchema, { type: "token", ...saved });
  } catch (error) {
    log.error(error);
    notice = {
      title: "Could not read the saved connection",
      error:
        "This phone could not open your saved sign-in. Close the app and open it again, or connect again.",
    };
  }
}

export const keepSession = (opened: ServerSession) =>
  Effect.sync(() => {
    session = opened;
    SecureStore.setItem(KEY, JSON.stringify(session), OPTIONS);
  });

function describeEnd(ended: ServerSession): Notice {
  const space = getSpace(ended);
  return space === null
    ? {
        title: "This phone is no longer connected",
        error: `It was removed from ${getServerName(ended)}, or not used for 30 days. Connect it again to go on.`,
      }
    : {
        title: `You no longer have access to “${space}”`,
        error:
          "The person who shared it removed you, or you did not open it for 30 days. Ask them for a new link.",
        isForGuest: true,
      };
}

export const forgetSession = Effect.fnUntraced(function* (reason: SessionEnd) {
  yield* Effect.promise(() => SecureStore.deleteItemAsync(KEY));
  clearAppsWidget();
  // The server cannot always be told, and must not reach this phone any more.
  yield* Effect.promise(() => unregisterForNotificationsAsync());
  // Several requests can find out, and only the first knows the server.
  if (session) {
    notice = reason === "refused" ? describeEnd(session) : null;
    session = null;
  }
});
