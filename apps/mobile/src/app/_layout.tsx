import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { AppState, useColorScheme } from "react-native";

import { SessionProvider } from "#/components/session-provider.tsx";
import { useColors } from "#/lib/theme.ts";
import { useSession } from "#/lib/use-session.ts";

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

// Loads again what is on screen when the user comes back to the app.
AppState.addEventListener("change", (state) => focusManager.setFocused(state === "active"));

function Screens() {
  const { session } = useSession();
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
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <Screens />
      </SessionProvider>
    </QueryClientProvider>
  );
}
