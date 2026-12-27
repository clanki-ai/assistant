import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useEffectEvent } from "react";

import { chatQuery, isChatGone } from "@clanki/client/data/chats";
import { ChatView } from "#/components/chat-view.tsx";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

/** Only for tasks. A notification about another chat leads to the thread. */
export default function TaskScreen() {
  const { chatId } = useLocalSearchParams<{ chatId: string }>();
  const router = useRouter();
  const { data: chat, error } = useScreenQuery(chatQuery(chatId));
  const isTask = chat?.parentId !== null && !isChatGone(error);
  const openThread = useEffectEvent(() => router.dismissTo("/"));
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- only the server knows which chat is a task
  useEffect(() => {
    if (!isTask) {
      openThread();
    }
  }, [isTask]);
  return isTask ? <ChatView chatId={chatId} /> : null;
}
