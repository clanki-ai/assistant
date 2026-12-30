import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import { unregisterForNotificationsAsync } from "expo-notifications";
import { router } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { Alert } from "react-native";

import { type Client, makeClient } from "@clanki/client/client";
import { chatQuery } from "@clanki/client/data/chats";
import { preload } from "@clanki/client/cache";
import { SessionEnded } from "@clanki/client/errors";
import {
  type Connection as ServerConnection,
  getSpace,
  Platform,
  type ServerSession,
  type SessionEnd,
} from "@clanki/client/platform";
import { makeRelay } from "@clanki/client/relay";
import { SavedAnswers } from "@clanki/client/saved";
import { log } from "@clanki/contracts/log";
import { clearAppsWidget } from "#/lib/apps-widget.ts";
import { openRelaySocket } from "#/lib/relay-socket.ts";
import { deleteAllAnswers, makeSavedAnswers } from "#/lib/saved-answers.ts";
import {
  formatConnections,
  parseConnections,
  parseOnlySession,
  type SavedConnection,
} from "#/lib/saved-connections.ts";
import { getServerName } from "#/lib/server-name.ts";

const KEY = "session";
/** Never leaves this phone, also not in a backup. */
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** A Clanki of the user, or a space that someone shares with them. */
export type Connection = SavedConnection & {
  /** Its own, so that nothing of one connection can show up in another. */
  readonly client: Client;
};

type Notice = { title: string; error: string; isForGuest?: boolean };

/** The first one is open. The others follow by when they were open last. */
let connections: readonly Connection[] = [];
let notice: Notice | null = null;
const listeners = new Set<() => void>();

export const getConnections = () => connections;
export const getOpenConnection = () => connections[0] ?? null;
/** Why the last connection ended. */
export const getNotice = () => notice;

export function subscribeToConnections(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const isOwner = ({ session }: Connection) => getSpace(session) === null;

function setConnections(next: readonly Connection[]): void {
  SecureStore.setItem(KEY, formatConnections(next), OPTIONS);
  const hasSwitched = next[0]?.id !== connections[0]?.id;
  connections = next;
  if (hasSwitched) {
    // Its links do not say which connection they are of.
    clearAppsWidget();
    if (next.length > 0) {
      router.dismissTo("/");
    }
  }
  for (const listener of listeners) {
    listener();
  }
}

export function openConnection(id: string): void {
  const chosen = connections.filter((connection) => connection.id === id);
  setConnections([...chosen, ...connections.filter((connection) => connection.id !== id)]);
}

/** The owner of a space can give it another name than it had in the link. */
export function renameSpace(id: string, space: string): void {
  setConnections(
    connections.map((connection) =>
      connection.id === id && connection.session.type === "relay"
        ? { ...connection, session: { ...connection.session, space } }
        : connection,
    ),
  );
}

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

const forget = Effect.fnUntraced(function* (id: string, reason: SessionEnd) {
  const ended = connections.find((connection) => connection.id === id);
  // Several requests can find out.
  if (!ended) {
    return;
  }
  const others = connections.filter((connection) => connection !== ended);
  const why = reason === "refused" ? describeEnd(ended.session) : null;
  notice = others.length === 0 ? why : null;
  setConnections(others);
  if (why && others.length > 0) {
    Alert.alert(why.title, why.error);
  }
  if (!others.some((other) => isOwner(other))) {
    // The server cannot always be told, and must not reach this phone any more.
    yield* Effect.promise(() => unregisterForNotificationsAsync());
  }
});

const makeConnection = ({ id, session }: SavedConnection): Connection => ({
  id,
  session,
  client: makeClient(
    Layer.merge(makePlatform({ id, session }), Layer.succeed(SavedAnswers, makeSavedAnswers(id))),
  ),
});

const makePlatform = (saved: SavedConnection | null) =>
  Layer.succeed(Platform, {
    connection: Effect.suspend(() =>
      saved && connections.some(({ id }) => id === saved.id)
        ? Effect.succeed<ServerConnection>(saved.session)
        : Effect.fail(new SessionEnded()),
    ),
    keep: (session) =>
      Effect.sync(() => {
        notice = null;
        setConnections([makeConnection({ id: randomUUID(), session }), ...connections]);
      }),
    forget: (reason) => (saved ? forget(saved.id, reason) : Effect.void),
    // The `fetch` of Expo waits forever by itself.
    timeout: "10 seconds",
    unreachable: (connection) => {
      if (getSpace(connection) !== null) {
        return "The computer that shares this with you is asleep or off, or this phone is not online. Try again later.";
      }
      return connection.type === "relay"
        ? "Check that this phone is online, and that the computer with Clanki is on and online."
        : "Check that Tailscale is connected on this phone, and that the computer with Clanki is on.";
    },
    relay: makeRelay(openRelaySocket),
    reportError: (error) => log.error(error),
  });

/** Adds a connection. */
export const pairingClient = makeClient(makePlatform(null));

/** A notification does not say which Clanki sent it. Undefined when that cannot be found out. */
export async function findConnectionOf(chatId: string): Promise<Connection | undefined> {
  const owned = connections.filter((connection) => isOwner(connection));
  if (owned.length < 2) {
    return owned[0];
  }
  const asking = owned.map(async (connection) => {
    await connection.client.run(preload(chatQuery(chatId)));
    return connection;
  });
  return Promise.any(asking).catch(() => undefined);
}

function readConnections(): readonly SavedConnection[] {
  // iOS keeps the keychain of an app that was deleted, but not its files.
  const marker = new File(Paths.document, "installed");
  if (!marker.exists) {
    SecureStore.setItem(KEY, "", OPTIONS);
    marker.create();
  }
  const text = SecureStore.getItem(KEY) ?? "";
  const only = parseOnlySession(text);
  if (!only) {
    return parseConnections(text);
  }
  const saved = [{ id: randomUUID(), session: only }];
  // They were not kept apart for each connection.
  deleteAllAnswers();
  SecureStore.setItem(KEY, formatConnections(saved), OPTIONS);
  return saved;
}

try {
  connections = readConnections().map((saved) => makeConnection(saved));
} catch (error) {
  log.error(error);
  notice = {
    title: "Could not read the saved connection",
    error:
      "This phone could not open your saved sign-in. Close the app and open it again, or connect again.",
  };
}
