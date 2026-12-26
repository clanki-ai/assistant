import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { useColorScheme } from "react-native";

import { ClientContext } from "@clanki/client/react";
import { client } from "#/lib/client.ts";
import { useSession } from "#/lib/connection.ts";
import { useColors } from "#/lib/theme.ts";

function Screens() {
  const session = useSession();
  const colors = useColors();
  const base = useColorScheme() === "dark" ? DarkTheme : DefaultTheme;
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
    <ThemeProvider value={theme}>
      <Stack>
        <Stack.Protected guard={session !== null}>
          <Stack.Screen name="(connected)" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={session === null}>
          <Stack.Screen name="connect" options={{ title: "Connect to Clanki" }} />
        </Stack.Protected>
      </Stack>
    </ThemeProvider>
  );
}

export default function Layout() {
  return (
    <ClientContext value={client}>
      <Screens />
    </ClientContext>
  );
}
