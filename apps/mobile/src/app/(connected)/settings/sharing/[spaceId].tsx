import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator } from "react-native";

import { appsQuery } from "@clanki/client/data/apps";
import { entitiesQuery } from "@clanki/client/data/entities";
import {
  deleteSpace,
  renameSpace,
  shareApp,
  shareTable,
  spacesQuery,
  unshareApp,
  unshareTable,
} from "@clanki/client/data/spaces";
import { useMutation } from "@clanki/client/react";
import {
  describeApp,
  describeMoves,
  describePlace,
  joinReaders,
} from "@clanki/client/space-tables";
import type { AppSummary } from "@clanki/contracts/apps/types";
import { toReadableName } from "@clanki/contracts/names";
import type { Space } from "@clanki/contracts/spaces/types";
import { BodyText } from "#/components/body-text.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { ActionRow, RowAction, RowGroup, Section, SwitchRow } from "#/components/section.tsx";
import { SpacePeople } from "#/components/space-people.tsx";
import { askName, confirm } from "#/lib/ask.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function SpaceScreen() {
  const { spaceId } = useLocalSearchParams<{ spaceId: string }>();
  const { data: spaces, error, reload, isReloading } = useScreenQuery(spacesQuery());
  const space = spaces?.find(({ id }) => id === spaceId);

  return (
    <Page>
      <Stack.Screen options={{ title: space?.name ?? "" }} />
      {!spaces && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
      <LoadError
        title={spaces ? "Could not refresh the space" : "Could not load the space"}
        error={error}
        isRetrying={isReloading}
        onRetry={reload}
      />
      {spaces && space ? (
        <>
          <SpaceName space={space} />
          <SpacePeople space={space} />
          <Apps space={space} spaces={spaces} />
          <Tables space={space} spaces={spaces} />
          <DeleteSpace space={space} />
        </>
      ) : null}
      {spaces && !space ? <BodyText isMuted>This space no longer exists.</BodyText> : null}
    </Page>
  );
}

function SpaceName({ space: { id, name } }: { space: Space }) {
  const rename = useMutation(renameSpace);
  return (
    <>
      <ErrorAlert title="Could not rename the space" error={rename.error} />
      <RowGroup>
        <ActionRow
          title="Name"
          value={name}
          isDisabled={rename.isPending}
          onPress={() =>
            askName({
              title: "Rename this space",
              message: "Its guests see this name too.",
              action: "Save",
              current: name,
              onName: (next) => rename.run({ id, name: next }),
            })
          }
        />
      </RowGroup>
    </>
  );
}

type ContentsProps = {
  space: Space;
  /** All of them, because a table or an app can be in another one. */
  spaces: readonly Space[];
};

function Apps({ space, spaces }: ContentsProps) {
  const { data: apps, error, reload, isReloading } = useScreenQuery(appsQuery());
  return (
    <Section title="Apps">
      <LoadError
        title={apps ? "Could not refresh the apps" : "Could not load the apps"}
        error={error}
        isRetrying={isReloading}
        onRetry={reload}
      />
      {!apps && !error ? <ActivityIndicator accessibilityLabel="Loading the apps" /> : null}
      {apps && apps.length > 0 ? (
        <RowGroup>
          {apps.map((app) => (
            <AppSwitch key={app.slug} app={app} space={space} spaces={spaces} />
          ))}
        </RowGroup>
      ) : null}
      {apps?.length === 0 ? <BodyText>No apps yet. Ask for one in the chat.</BodyText> : null}
    </Section>
  );
}

function Tables({ space, spaces }: ContentsProps) {
  const { data: tables, error, reload, isReloading } = useScreenQuery(entitiesQuery());
  // oxlint-disable-next-line unicorn/no-array-sort -- Hermes has no toSorted
  const sorted = tables && [...tables].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Section title="Tables">
      <LoadError
        title={tables ? "Could not refresh the tables" : "Could not load the tables"}
        error={error}
        isRetrying={isReloading}
        onRetry={reload}
      />
      {!tables && !error ? <ActivityIndicator accessibilityLabel="Loading the tables" /> : null}
      {sorted && sorted.length > 0 ? (
        <>
          <RowGroup>
            {sorted.map(({ name }) => (
              <TableSwitch key={name} entity={name} space={space} spaces={spaces} />
            ))}
          </RowGroup>
          <BodyText isMuted>Guests see everything in a table that is on.</BodyText>
        </>
      ) : null}
      {tables?.length === 0 ? (
        <BodyText>No tables yet. Ask Clanki in the chat to track something.</BodyText>
      ) : null}
    </Section>
  );
}

/** The tables that the app reads follow it. */
function AppSwitch({ app, space, spaces }: ContentsProps & { app: AppSummary }) {
  const { slug, name, tables } = app;
  const params = { id: space.id, slug };
  const change = useMutation((isOn: boolean) => (isOn ? shareApp(params) : unshareApp(params)));
  // Apart from the switch, which stays on meanwhile.
  const add = useMutation(shareApp);
  const current = spaces.find((other) => other.apps.some((shared) => shared.slug === slug));
  const isHere = current?.id === space.id;
  const isMissingSome = tables.some((table) => !space.tables.includes(table));
  const share = () => {
    if (isHere) {
      add.run(params);
    } else {
      change.run(true);
    }
  };
  const askOrShare = () => {
    const moves = describeMoves(tables, space, spaces);
    if (moves === null) {
      share();
    } else {
      confirm({
        title: `Move the data of ${name}?`,
        message: moves,
        action: "Move and share",
        onConfirm: share,
      });
    }
  };

  return (
    <SwitchRow
      title={name}
      detail={describeApp(app, space, current)}
      isOn={isHere}
      isChanging={change.isPending}
      onChange={(isOn) => {
        if (isOn) {
          askOrShare();
        } else {
          change.run(false);
        }
      }}
    >
      {isHere && isMissingSome ? (
        <RowAction
          label="Share this too"
          spokenLabel={`Share all data of ${name}`}
          isDisabled={add.isPending}
          onPress={askOrShare}
        />
      ) : null}
      <ErrorAlert title="Could not change this" error={change.error} />
      <ErrorAlert title="Could not share the data" error={add.error} />
    </SwitchRow>
  );
}

/** Follows the apps in the space that need the table, if there are any. */
function TableSwitch({ entity, space, spaces }: ContentsProps & { entity: string }) {
  const params = { id: space.id, entity };
  const change = useMutation((isOn: boolean) => (isOn ? shareTable(params) : unshareTable(params)));
  const current = spaces.find((other) => other.tables.includes(entity));
  const isHere = current?.id === space.id;
  const readers = isHere ? joinReaders(entity, space) : "";
  return (
    <SwitchRow
      title={toReadableName(entity)}
      detail={isHere ? (readers ? `Used by ${readers}` : undefined) : describePlace(current)}
      isOn={isHere}
      isChanging={change.isPending}
      isLocked={readers !== ""}
      onChange={change.run}
    >
      <ErrorAlert title="Could not change this" error={change.error} />
    </SwitchRow>
  );
}

function DeleteSpace({ space: { id, name } }: { space: Space }) {
  const router = useRouter();
  const remove = useMutation(deleteSpace);
  return (
    <>
      <ErrorAlert title="Could not delete the space" error={remove.error} />
      <RowGroup>
        <ActionRow
          isDestructive
          title={remove.isPending ? "Deleting…" : "Delete this space"}
          detail="You keep its apps and tables, and nobody else sees them any more"
          isDisabled={remove.isPending}
          onPress={() =>
            confirm({
              title: `Delete ${name}?`,
              message:
                "Its apps and tables become private again. Its people are removed, and lose access at once.",
              action: "Delete",
              onConfirm: () => remove.run(id, { onSuccess: () => router.back() }),
            })
          }
        />
      </RowGroup>
    </>
  );
}
