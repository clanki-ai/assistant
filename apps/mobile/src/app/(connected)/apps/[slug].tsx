import { Stack, useLocalSearchParams } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { ActivityIndicator, View } from "react-native";

import { appQuery, reloadApp } from "@clanki/client/data/apps";
import { useMutation } from "@clanki/client/react";
import { AppView } from "#/components/app-view.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function AppScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const headerHeight = useHeaderHeight();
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
  return (
    <>
      <Stack.Screen options={{ title: app?.name ?? "" }} />
      {app ? (
        <>
          {error ? (
            <View style={{ padding: 20, paddingTop: headerHeight + 20 }}>{loadError}</View>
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
