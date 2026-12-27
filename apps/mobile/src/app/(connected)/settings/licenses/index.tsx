import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, View } from "react-native";

import { BodyText } from "#/components/body-text.tsx";
import { ActionRow } from "#/components/section.tsx";
import { licenses } from "#/lib/licenses.ts";
import { useColors } from "#/lib/theme.ts";

export default function LicensesScreen() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const shown = licenses.filter(({ name, license }) =>
    `${name} ${license ?? ""}`.toLowerCase().includes(wanted),
  );

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: "Search by package or license",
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
        data={shown}
        keyExtractor={({ name, version }) => `${name}@${version}`}
        ItemSeparatorComponent={Separator}
        ListEmptyComponent={
          <View style={{ padding: 20 }}>
            <BodyText isMuted>No package matches.</BodyText>
          </View>
        }
        renderItem={({ item: { name, version, license } }) => (
          <ActionRow
            isLink
            title={name}
            detail={version}
            value={license ?? undefined}
            onPress={() =>
              router.push({ pathname: "/settings/licenses/notice", params: { name, version } })
            }
          />
        )}
      />
    </>
  );
}

function Separator() {
  return <View style={{ height: 1, backgroundColor: useColors().border }} />;
}
