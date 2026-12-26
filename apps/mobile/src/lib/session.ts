import { File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { z } from "zod";

import { apiRequest, unreadable } from "#/lib/api/client.ts";
import type { PairingLink } from "#/lib/pairing-link.ts";
import { sessionApi } from "@clanki/contracts/api/endpoints";
import { parseJsonRecord } from "@clanki/contracts/zod/json";

const KEY = "session";
/** Never leaves this phone, also not in a backup. */
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** Together, so that a token cannot go to another server than the one it is of. */
const sessionSchema = z.object({ origin: z.string(), token: z.string() });
export type Session = z.infer<typeof sessionSchema>;

/** Null when this phone is not connected. */
export function readSession(): Session | null {
  // iOS keeps the keychain of an app that was deleted, but not its files.
  const marker = new File(Paths.document, "installed");
  if (!marker.exists) {
    SecureStore.setItem(KEY, "", OPTIONS);
    marker.create();
    return null;
  }
  return sessionSchema.safeParse(parseJsonRecord(SecureStore.getItem(KEY) ?? "")).data ?? null;
}

export async function forgetSession(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY);
}

/** Uses up the link, and keeps the session that it opens. */
export async function connect({ origin, token: link }: PairingLink): Promise<Session> {
  const app = Platform.OS === "ios" && Platform.isPad ? "iPad" : "iPhone";
  const opened = await apiRequest({ origin, token: null }, sessionApi, "POST", {
    body: { link, app },
  });
  // The other clients get a cookie instead.
  if (!opened) {
    throw unreadable();
  }
  const session = { origin, token: opened.token };
  await SecureStore.setItemAsync(KEY, JSON.stringify(session), OPTIONS);
  return session;
}

export const checkSession = (session: Session) => apiRequest(session, sessionApi, "GET");

/** Ends the session on the server. Also succeeds when it has ended already. */
export const endSession = (session: Session) => apiRequest(session, sessionApi, "DELETE");
