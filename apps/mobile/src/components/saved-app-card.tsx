import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import Animated from "react-native-reanimated";

import { appsQuery } from "@clanki/client/data/apps";
import type { SavedApp } from "@clanki/client/message-items";
import { describeSavedApp } from "@clanki/client/saved-app";
import { ActivityDot } from "#/components/activity-dot.tsx";
import { AppIcon } from "#/components/app-icon.tsx";
import { pop, usePopIn } from "#/lib/motion.ts";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export function SavedAppCard({ app }: { app: SavedApp }) {
  const router = useRouter();
  const colors = useColors();
  // The sidebar says so when they did not load.
  const { data: apps } = useScreenQuery(appsQuery());
  // Only of a card that the user saw while the app was made. The chat adds a card again when it scrolls.
  const [makingHeight, setMakingHeight] = useState<number | null>(null);
  const popIn = usePopIn(0.95, 60);
  const hasBecomeReady = makingHeight !== null && !app.isMaking;
  const { name, icon, status } = describeSavedApp(app, apps);
  return (
    <Pressable
      accessibilityRole={app.isMaking ? "text" : "button"}
      accessibilityLabel={app.isMaking ? `${name}. ${status}` : `Open ${name}`}
      disabled={app.isMaking}
      onPress={() => router.push({ pathname: "/apps/[slug]", params: { slug: app.slug } })}
      onLayout={
        app.isMaking ? ({ nativeEvent }) => setMakingHeight(nativeEvent.layout.height) : undefined
      }
      style={({ pressed }) => ({
        // Its text is shorter once the app is ready, which would move the chat.
        minHeight: app.isMaking ? undefined : (makingHeight ?? undefined),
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
      {/* The key adds it again, which plays the animation. */}
      <Animated.View
        key={hasBecomeReady ? "ready" : "still"}
        {...(hasBecomeReady ? { entering: pop } : null)}
      >
        <AppIcon icon={icon} isLarge />
      </Animated.View>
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
        <Animated.View
          {...(hasBecomeReady ? { entering: popIn } : null)}
          style={{
            paddingVertical: 8,
            paddingHorizontal: 18,
            borderRadius: 20,
            borderCurve: "continuous",
            backgroundColor: colors.primary,
          }}
        >
          <Text style={{ color: colors.primaryText, fontSize: 16, fontWeight: "600" }}>Open</Text>
        </Animated.View>
      )}
    </Pressable>
  );
}
