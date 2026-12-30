import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar, useColorScheme } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { ClientContext } from "@clanki/client/react";
import { useAppUpdate } from "#/lib/app-update.ts";
import { client } from "#/lib/client.ts";
import { useSession } from "#/lib/connection.ts";
import { useColors } from "#/lib/theme.ts";
import { applyThemeMode } from "#/lib/theme-mode.ts";

applyThemeMode();

function AppUpdate() {
  useAppUpdate();
  return null;
}

export default function Layout() {
  const session = useSession();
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
    <ClientContext value={client}>
      <ThemeProvider value={theme}>
        <KeyboardProvider>
          <AppUpdate />
          {/* By itself, it follows iOS instead of the theme that the user chose. */}
          <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
          <Stack>
            <Stack.Protected guard={session !== null}>
              <Stack.Screen name="(connected)" options={{ headerShown: false }} />
            </Stack.Protected>
            <Stack.Protected guard={session === null}>
              <Stack.Screen name="connect" options={{ title: "" }} />
            </Stack.Protected>
          </Stack>
        </KeyboardProvider>
      </ThemeProvider>
    </ClientContext>
  );
}
