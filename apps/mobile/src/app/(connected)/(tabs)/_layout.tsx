import { useRouter } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";

import { useColors } from "#/lib/theme.ts";

export default function TabsLayout() {
  const router = useRouter();
  return (
    <NativeTabs tintColor={useColors().text}>
      <NativeTabs.Trigger name="(chats)" accessibilityLabel="Chats">
        <NativeTabs.Trigger.Label hidden />
        <NativeTabs.Trigger.Icon sf="bubble.left.and.bubble.right" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="entities" accessibilityLabel="Data">
        <NativeTabs.Trigger.Label hidden />
        <NativeTabs.Trigger.Icon sf="tablecells" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="automations" accessibilityLabel="Automations">
        <NativeTabs.Trigger.Label hidden />
        <NativeTabs.Trigger.Icon sf="bolt" />
      </NativeTabs.Trigger>
      {/* A button: iOS sets only the search tab apart, and a disabled tab still reports its presses. */}
      <NativeTabs.Trigger
        name="new-chat"
        role="search"
        disabled
        accessibilityLabel="New chat"
        listeners={{
          tabPress: () => router.push({ pathname: "/chats/[chatId]", params: { chatId: "new" } }),
        }}
      >
        <NativeTabs.Trigger.Label hidden />
        <NativeTabs.Trigger.Icon sf="square.and.pencil" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
