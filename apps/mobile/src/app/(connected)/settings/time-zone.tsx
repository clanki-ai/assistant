import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, View } from "react-native";

import {
  chooseTimeZone,
  describeTimeZone,
  getTimeZoneLabel,
  timeZoneChoicesQuery,
  timeZoneQuery,
} from "@clanki/client/data/time-zone";
import { useMutation } from "@clanki/client/react";
import { BodyText } from "#/components/body-text.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { CardPart } from "#/components/item-list.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { ActionRow } from "#/components/section.tsx";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function TimeZoneScreen() {
  const router = useRouter();
  const timeZone = useScreenQuery(timeZoneQuery());
  const choices = useScreenQuery(timeZoneChoicesQuery());
  const choose = useMutation(chooseTimeZone);
  const [search, setSearch] = useState("");

  const error = timeZone.error ?? choices.error;
  const isLoaded = timeZone.data !== undefined && choices.data !== undefined;
  const wanted = search.trim().toLowerCase();
  const shown = isLoaded
    ? [null, ...choices.data].filter((zone) =>
        getTimeZoneLabel(zone).toLowerCase().includes(wanted),
      )
    : [];

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: "Search a city",
            autoCapitalize: "none",
            hideWhenScrolling: false,
            onChangeText: ({ nativeEvent }) => setSearch(nativeEvent.text),
          },
        }}
      />
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 20 }}
        data={shown}
        keyExtractor={(zone) => zone ?? "automatic"}
        ListHeaderComponent={
          <View style={{ gap: 12, paddingVertical: 20, paddingHorizontal: 16 }}>
            {isLoaded || error ? null : (
              <ActivityIndicator accessibilityLabel="Loading the time zones" />
            )}
            <LoadError
              title={isLoaded ? "Could not refresh the time zone" : "Could not load the time zone"}
              error={error}
              isRetrying={timeZone.isReloading || choices.isReloading}
              onRetry={() => {
                timeZone.reload();
                choices.reload();
              }}
            />
            <ErrorAlert title="Could not change the time zone" error={choose.error} />
            {timeZone.data ? <BodyText isMuted>{describeTimeZone(timeZone.data)}</BodyText> : null}
          </View>
        }
        ListEmptyComponent={
          isLoaded ? (
            <View style={{ paddingHorizontal: 16 }}>
              <BodyText isMuted>No time zones found.</BodyText>
            </View>
          ) : undefined
        }
        renderItem={({ item: zone, index }) => (
          <CardPart isFirst={index === 0} isLast={index === shown.length - 1}>
            <ActionRow
              title={getTimeZoneLabel(zone)}
              isChosen={zone === timeZone.data?.chosen}
              onPress={() => choose.run(zone, { onSuccess: () => router.back() })}
            />
          </CardPart>
        )}
      />
    </>
  );
}
