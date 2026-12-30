import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { appsQuery } from "@clanki/client/data/apps";
import type { SavedApp } from "@clanki/client/message-items";
import { describeSavedApp } from "@clanki/client/saved-app";
import { ActivityDot } from "#/components/activity-dot.tsx";
import { AppIcon } from "#/components/app-icon.tsx";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export function SavedAppCard({ app }: { app: SavedApp }) {
  const router = useRouter();
  const colors = useColors();
  // The sidebar says so when they did not load.
  const { data: apps } = useScreenQuery(appsQuery());
  const { name, icon, status } = describeSavedApp(app, apps);
  return (
    <Pressable
      accessibilityRole={app.isMaking ? "text" : "button"}
      accessibilityLabel={app.isMaking ? `${name}. ${status}` : `Open ${name}`}
      disabled={app.isMaking}
      onPress={() => router.push({ pathname: "/apps/[slug]", params: { slug: app.slug } })}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        padding: 14,
        borderRadius: 26,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: colors.border,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <AppIcon icon={icon} isLarge />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: colors.text, fontSize: 18, lineHeight: 24, fontWeight: "600" }}>
          {name}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {app.isMaking ? <ActivityDot /> : null}
          <Text style={{ flexShrink: 1, color: colors.mutedText, fontSize: 15, lineHeight: 21 }}>
            {status}
          </Text>
        </View>
      </View>
      {app.isMaking ? null : (
        <View
          style={{
            paddingVertical: 8,
            paddingHorizontal: 18,
            borderRadius: 20,
            borderCurve: "continuous",
            backgroundColor: colors.primary,
          }}
        >
          <Text style={{ color: colors.primaryText, fontSize: 16, fontWeight: "600" }}>Open</Text>
        </View>
      )}
    </Pressable>
  );
}
