import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from "react-native";

import {
  describeColumnType,
  entitiesQuery,
  getShownColumns,
  linksQuery,
  reloadTables,
  type ShownColumn,
} from "@clanki/client/data/entities";
import { useMutation } from "@clanki/client/react";
import { toReadableName } from "@clanki/contracts/names";
import { BodyText } from "#/components/body-text.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { PageTitle } from "#/components/page-title.tsx";
import { Page } from "#/components/page.tsx";
import { RowGroup, Section } from "#/components/section.tsx";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function AboutTableScreen() {
  const { entity: name } = useLocalSearchParams<{ entity: string }>();
  const entities = useScreenQuery(entitiesQuery());
  const links = useScreenQuery(linksQuery());
  const reload = useMutation(reloadTables);
  const entity = entities.data?.find((candidate) => candidate.name === name);
  const isMissing = entities.data !== undefined && !entity;
  const columns = entity && links.data && getShownColumns(entity, links.data);
  const error = entities.error ?? links.error;

  return (
    <Page>
      <Stack.Screen options={{ title: "About this table" }} />
      <PageTitle>{toReadableName(name)}</PageTitle>
      {entity?.description ? <BodyText>{entity.description}</BodyText> : null}
      {!columns && !isMissing && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
      <LoadError
        title="Could not load the columns"
        error={error}
        isRetrying={reload.isPending}
        onRetry={() => reload.run()}
      />
      {isMissing ? <BodyText isMuted>This table no longer exists.</BodyText> : null}
      {columns ? (
        <Section title="Columns">
          {columns.length === 0 ? (
            <BodyText isMuted>No columns yet.</BodyText>
          ) : (
            <RowGroup>
              {columns.map((column) => (
                <ColumnRow key={column.name} column={column} />
              ))}
            </RowGroup>
          )}
        </Section>
      ) : null}
    </Page>
  );
}

function ColumnRow({ column }: { column: ShownColumn }) {
  const colors = useColors();
  const router = useRouter();
  const isStacked = useWindowDimensions().fontScale > 1.3;
  const { label, description, target } = column;
  const type = describeColumnType(column);
  const small = { color: colors.mutedText, fontSize: 15, lineHeight: 20 };
  const inset = { gap: 2, paddingVertical: 12, paddingHorizontal: 16 };
  const content = (
    <>
      <View
        style={
          isStacked
            ? { gap: 2 }
            : {
                flexDirection: "row",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: 16,
              }
        }
      >
        <Text style={{ flexShrink: 1, color: colors.text, fontSize: 17 }}>{label}</Text>
        <Text style={[small, { flexShrink: 1 }, target === null ? null : { color: colors.link }]}>
          {type}
        </Text>
      </View>
      {description ? <Text style={small}>{description}</Text> : null}
    </>
  );
  if (target === null) {
    return (
      <View accessible style={[inset, { backgroundColor: colors.card }]}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push({ pathname: "/entities/[entity]", params: { entity: target } })}
      style={({ pressed }) => [inset, { backgroundColor: pressed ? colors.border : colors.card }]}
    >
      {content}
    </Pressable>
  );
}
