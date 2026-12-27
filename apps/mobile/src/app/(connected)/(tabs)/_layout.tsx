import { NativeTabs } from "expo-router/native-tabs";

import { useColors } from "#/lib/theme.ts";

export default function TabsLayout() {
  return (
    <NativeTabs tintColor={useColors().text}>
      <NativeTabs.Trigger name="(chats)" accessibilityLabel="Chat">
        <NativeTabs.Trigger.Label hidden />
        <NativeTabs.Trigger.Icon sf={{ default: "bubble.left", selected: "bubble.left.fill" }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="apps" accessibilityLabel="Apps">
        <NativeTabs.Trigger.Label hidden />
        <NativeTabs.Trigger.Icon
          sf={{ default: "square.grid.2x2", selected: "square.grid.2x2.fill" }}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="entities" accessibilityLabel="Data">
        <NativeTabs.Trigger.Label hidden />
        <NativeTabs.Trigger.Icon sf={{ default: "tablecells", selected: "tablecells.fill" }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="automations" accessibilityLabel="Automations">
        <NativeTabs.Trigger.Label hidden />
        <NativeTabs.Trigger.Icon sf={{ default: "bolt", selected: "bolt.fill" }} />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
