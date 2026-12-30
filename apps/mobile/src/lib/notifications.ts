import Constants from "expo-constants";
import {
  clearLastNotificationResponse,
  getExpoPushTokenAsync,
  getPermissionsAsync,
  type Notification,
  requestPermissionsAsync,
  setNotificationHandler,
  useLastNotificationResponse,
} from "expo-notifications";
import * as Schema from "effect/Schema";
import { usePathname, useRouter } from "expo-router";
import { useEffect, useEffectEvent } from "react";

import { threadQuery } from "@clanki/client/data/chats";
import { useQuery } from "@clanki/client/react";
import { useSpace } from "#/lib/connection.ts";
import { findConnectionOf, getOpenConnection, openConnection } from "#/lib/connections.ts";
import { log } from "@clanki/contracts/log";
import { parseOrNull } from "@clanki/contracts/parse";

const dataSchema = Schema.Struct({ chatId: Schema.String });
const projectSchema = Schema.Struct({
  eas: Schema.Struct({ projectId: Schema.String }),
});

const getChatId = ({ request }: Notification) =>
  parseOrNull(dataSchema, request.content.data)?.chatId;

/** Whether the user forbade them. Then only the settings of iOS can change that. */
export async function areNotificationsForbidden(): Promise<boolean> {
  const { granted, canAskAgain } = await getPermissionsAsync();
  return !granted && !canAskAgain;
}

/** What Expo calls this phone. Asks the user first, and is null when they do not allow it. */
export async function getPushToken(): Promise<string | null> {
  const { granted } = await requestPermissionsAsync({
    ios: { allowAlert: true, allowSound: true },
  });
  if (!granted) {
    return null;
  }
  const project = parseOrNull(projectSchema, Constants.expoConfig?.extra);
  if (!project) {
    throw new Error("This version of the app cannot show notifications.");
  }
  try {
    return (await getExpoPushTokenAsync({ projectId: project.eas.projectId })).data;
  } catch (error) {
    log.error(error);
    throw new Error("Check that this phone is online, and try again.", { cause: error });
  }
}

/**
 * Opens the thread or task of a notification that the user taps, and is quiet about the one they look
 * at. A guest gets none, but their phone can also have a Clanki of its own.
 */
export function useNotifications(): void {
  const router = useRouter();
  const pathname = usePathname();
  const isGuest = useSpace() !== null;
  const threadId = useQuery(isGuest ? null : threadQuery()).data?.id;
  // Undefined on every other screen.
  const openChatId = pathname === "/" ? threadId : /^\/chats\/([^/]+)$/.exec(pathname)?.[1];
  const tapped = useLastNotificationResponse()?.notification;

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- iOS asks this outside of React
  useEffect(() => {
    setNotificationHandler({
      handleNotification: (notification) => {
        const isNews = openChatId === undefined || openChatId !== getChatId(notification);
        return Promise.resolve({
          shouldShowBanner: isNews,
          shouldShowList: isNews,
          shouldPlaySound: isNews,
          shouldSetBadge: false,
        });
      },
    });
  }, [openChatId]);

  const open = useEffectEvent(async (notification: Notification) => {
    const chatId = getChatId(notification);
    const connection = chatId === undefined ? undefined : await findConnectionOf(chatId);
    if (connection && connection.id !== getOpenConnection()?.id) {
      // Its own screens then get the notification, which waits for them.
      openConnection(connection.id);
      return;
    }
    // Otherwise it would open again with the next connection.
    clearLastNotificationResponse();
    if (!connection || chatId === undefined || chatId === openChatId) {
      return;
    }
    if (chatId === threadId) {
      router.dismissTo("/");
      return;
    }
    router.push({ pathname: "/chats/[chatId]", params: { chatId } });
  });
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- a tap comes from outside of the app
  useEffect(() => {
    if (tapped) {
      void open(tapped);
    }
  }, [tapped]);
}
