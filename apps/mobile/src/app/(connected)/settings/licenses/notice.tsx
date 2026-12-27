import { Stack, useLocalSearchParams } from "expo-router";
import { Text } from "react-native";

import { BodyText } from "#/components/body-text.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Page } from "#/components/page.tsx";
import { licenses } from "#/lib/licenses.ts";
import { useColors } from "#/lib/theme.ts";

export default function NoticeScreen() {
  const colors = useColors();
  const { name, version } = useLocalSearchParams<{ name: string; version: string }>();
  const found = licenses.find((entry) => entry.name === name && entry.version === version);

  return (
    <Page>
      <Stack.Screen options={{ title: name }} />
      {found ? (
        <>
          <BodyText isMuted>{[version, found.license].filter(Boolean).join(" · ")}</BodyText>
          {/* Small, because most notices have lines of 80 characters. */}
          <Text selectable style={{ color: colors.text, fontSize: 13, lineHeight: 19 }}>
            {found.notice ??
              `This package comes without a notice. Its license is ${found.license}.`}
          </Text>
        </>
      ) : (
        <ErrorAlert
          title="Could not find this package"
          error="The app does not have it any more."
        />
      )}
    </Page>
  );
}
