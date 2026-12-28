import { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { ActivityIndicator, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { appQuery, reloadApp } from "@clanki/client/data/apps";
import { useMutation } from "@clanki/client/react";
import { AppView } from "#/components/app-view.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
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
