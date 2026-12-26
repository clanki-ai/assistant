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
    throw new Error("This build of the app has no Expo project, which notifications need.");
  }
  return (await getExpoPushTokenAsync({ projectId: project.eas.projectId })).data;
}

/** Opens the chat of a notification that the user taps, and is quiet about the one they look at. */
export function useNotifications(): void {
  const router = useRouter();
  const pathname = usePathname();
  const tapped = useLastNotificationResponse()?.notification;

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- iOS asks this outside of React
  useEffect(() => {
    setNotificationHandler({
      handleNotification: (notification) => {
        const isNews = pathname !== `/chats/${getChatId(notification)}`;
        return Promise.resolve({
          shouldShowBanner: isNews,
          shouldShowList: isNews,
          shouldPlaySound: isNews,
          shouldSetBadge: false,
        });
      },
    });
  }, [pathname]);

  const open = useEffectEvent((notification: Notification) => {
    // Otherwise it would open again with the next connection.
    clearLastNotificationResponse();
    const chatId = getChatId(notification);
    if (chatId === undefined || pathname === `/chats/${chatId}`) {
      return;
    }
    const chat = { pathname: "/chats/[chatId]", params: { chatId } } as const;
    // On top of the sheet, the chat would be a sheet as well, without a way back.
    if (pathname === "/settings") {
      router.replace(chat);
    } else {
      router.push(chat);
    }
  });
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- a tap comes from outside of the app
  useEffect(() => {
    if (tapped) {
      open(tapped);
    }
  }, [tapped]);
}
