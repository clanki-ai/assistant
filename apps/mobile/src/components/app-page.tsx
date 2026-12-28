import { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { ActivityIndicator, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { appQuery, reloadApp } from "@clanki/client/data/apps";
import { Refused } from "@clanki/client/errors";
import { useMutation } from "@clanki/client/react";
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
  const { data: app, error } = useScreenQuery(appQuery(slug));
  const reload = useMutation(reloadApp);

  // The owner of a space can take the app out of it while a guest looks at it.
  const isWithdrawn = error instanceof Refused && error.code === "app_not_found";
  if (useSpace() !== null && isWithdrawn) {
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
      isRetrying={reload.isPending}
      onRetry={() => reload.run(slug)}
    />
  );
  const headerShown = !isFullScreen || (!app && error !== null);
  return (
    <>
      <Stack.Screen options={{ title: app?.name ?? "", headerShown }} />
      {app ? (
        <>
          {error ? (
            <View style={{ padding: 20, paddingTop: (headerShown ? headerHeight : top) + 20 }}>
              {loadError}
            </View>
          ) : null}
          <AppView key={app.source} source={app.source} />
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
