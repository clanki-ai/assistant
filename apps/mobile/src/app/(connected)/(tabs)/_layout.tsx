import { NativeTabs } from "expo-router/native-tabs";

import { useColors } from "#/lib/theme.ts";

export default function TabsLayout() {
  return (
    <NativeTabs tintColor={useColors().text}>
      <NativeTabs.Trigger name="(chats)">
        <NativeTabs.Trigger.Label>Chats</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="bubble.left.and.bubble.right" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="entities">
        <NativeTabs.Trigger.Label>Entities</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="tablecells" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
