import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar, useColorScheme } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { ClientContext } from "@clanki/client/react";
import { useAppUpdate } from "#/lib/app-update.ts";
import { useOpenConnection } from "#/lib/connection.ts";
import { pairingClient } from "#/lib/connections.ts";
import { useColors } from "#/lib/theme.ts";
import { applyThemeMode } from "#/lib/theme-mode.ts";

applyThemeMode();

function AppUpdate() {
  useAppUpdate();
  return null;
}

export default function Layout() {
  const connection = useOpenConnection();
  const colors = useColors();
  const isDark = useColorScheme() === "dark";
  const base = isDark ? DarkTheme : DefaultTheme;
  const theme = {
    ...base,
    colors: {
      ...base.colors,
      background: colors.background,
      card: colors.background,
      text: colors.text,
      border: colors.border,
      primary: colors.primary,
    },
  };
  return (
    <ClientContext value={pairingClient}>
      <ThemeProvider value={theme}>
        <KeyboardProvider>
          <AppUpdate />
          {/* By itself, it follows iOS instead of the theme that the user chose. */}
          <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
          <Stack>
            <Stack.Protected guard={connection !== null}>
              <Stack.Screen name="(connected)" options={{ headerShown: false }} />
            </Stack.Protected>
            {/* Over the open connection, to add another one. */}
            <Stack.Screen name="connect" options={{ title: "", presentation: "modal" }} />
          </Stack>
        </KeyboardProvider>
      </ThemeProvider>
    </ClientContext>
  );
}
