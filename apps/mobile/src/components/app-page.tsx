import { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { ActivityIndicator, Alert, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { appQuery } from "@clanki/client/data/apps";
import { Refused } from "@clanki/client/errors";
import { describeReads } from "@clanki/client/space-tables";
import { BodyText } from "#/components/body-text.tsx";
import { AppView } from "#/components/app-view.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { useSpace } from "#/lib/connection.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

type AppPageProps = {
  slug: string;
  /** Without a header, except when there is only an error, which needs a way out. */
  isFullScreen?: boolean;
};

export function AppPage({ slug, isFullScreen = false }: AppPageProps) {
  const headerHeight = useHeaderHeight();
  const { top } = useSafeAreaInsets();
  const { data: app, error, reload, isReloading } = useScreenQuery(appQuery(slug));

  // The owner of a space can take the app out of it while a guest looks at it.
  const isWithdrawn = error instanceof Refused && error.code === "app_not_found";
  const isGuest = useSpace() !== null;
  if (isGuest && isWithdrawn) {
    return (
      <Page>
        <Stack.Screen options={{ title: "", headerShown: true }} />
        <BodyText isMuted>This app is not shared with you any more.</BodyText>
      </Page>
    );
  }

  const loadError = (
    <LoadError
      title={`Could not ${app ? "refresh" : "load"} the app`}
      error={error}
      isRetrying={isReloading}
      onRetry={reload}
    />
  );
  const headerShown = !isFullScreen || (!app && error !== null);
  return (
    <>
      <Stack.Screen options={{ title: app?.name ?? "", headerShown }} />
      {app ? (
        <>
          {/* A guest is not told of tables, because some can be outside their space. */}
          {isGuest || !headerShown ? null : (
            <Stack.Toolbar placement="right">
              <Stack.Toolbar.Button
                icon="info.circle"
                accessibilityLabel="What this app can read"
                onPress={() =>
                  Alert.alert(
                    describeReads(app),
                    "Ask Clanki in the chat to change what this app can read.",
                  )
                }
              />
            </Stack.Toolbar>
          )}
          {error ? (
            <View style={{ padding: 20, paddingTop: (headerShown ? headerHeight : top) + 20 }}>
              {loadError}
            </View>
          ) : null}
          <AppView key={app.source} slug={slug} source={app.source} />
        </>
      ) : (
        <Page>
          {error ? null : <ActivityIndicator accessibilityLabel="Loading" />}
          {loadError}
        </Page>
      )}
    </>
  );
}
