import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator } from "react-native";

import { appsQuery, reloadApps } from "@clanki/client/data/apps";
import { entitiesQuery, reloadEntities } from "@clanki/client/data/entities";
import {
  deleteSpace,
  reloadSpaces,
  renameSpace,
  shareApp,
  shareTable,
  spacesQuery,
  unshareApp,
  unshareTable,
} from "@clanki/client/data/spaces";
import { useMutation } from "@clanki/client/react";
import { toReadableName } from "@clanki/contracts/chats/tool-approval/text";
import type { Space } from "@clanki/contracts/spaces/types";
import { BodyText } from "#/components/body-text.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { ActionRow, RowGroup, Section, SwitchRow } from "#/components/section.tsx";
import { SpacePeople } from "#/components/space-people.tsx";
import { askName, confirm } from "#/lib/ask.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function SpaceScreen() {
  const { spaceId } = useLocalSearchParams<{ spaceId: string }>();
  const { data: spaces, error } = useScreenQuery(spacesQuery());
  const reload = useMutation(reloadSpaces);
  const space = spaces?.find(({ id }) => id === spaceId);

  return (
    <Page>
      <Stack.Screen options={{ title: space?.name ?? "" }} />
      {!spaces && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
      <LoadError
        title={spaces ? "Could not refresh the space" : "Could not load the space"}
        error={error}
        isRetrying={reload.isPending}
        onRetry={reload.run}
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
  const { data: apps, error } = useScreenQuery(appsQuery());
  const reload = useMutation(reloadApps);
  return (
    <Section title="Apps">
      <LoadError
        title={apps ? "Could not refresh the apps" : "Could not load the apps"}
        error={error}
        isRetrying={reload.isPending}
        onRetry={reload.run}
      />
      {!apps && !error ? <ActivityIndicator accessibilityLabel="Loading the apps" /> : null}
      {apps && apps.length > 0 ? (
        <>
          <RowGroup>
            {apps.map(({ slug, name }) => (
              <AppSwitch
                key={slug}
                spaceId={space.id}
                slug={slug}
                name={name}
                current={spaces.find((other) => other.apps.some((app) => app.slug === slug))}
              />
            ))}
          </RowGroup>
          <BodyText isMuted>
            An app shows guests only data from the tables in this space. Turn those on too.
          </BodyText>
        </>
      ) : null}
      {apps?.length === 0 ? <BodyText>No apps yet. Ask for one in the chat.</BodyText> : null}
    </Section>
  );
}

function Tables({ space, spaces }: ContentsProps) {
  const { data: tables, error } = useScreenQuery(entitiesQuery());
  const reload = useMutation(reloadEntities);
  // oxlint-disable-next-line unicorn/no-array-sort -- Hermes has no toSorted
  const sorted = tables && [...tables].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Section title="Tables">
      <LoadError
        title={tables ? "Could not refresh the tables" : "Could not load the tables"}
        error={error}
        isRetrying={reload.isPending}
        onRetry={reload.run}
      />
      {!tables && !error ? <ActivityIndicator accessibilityLabel="Loading the tables" /> : null}
      {sorted && sorted.length > 0 ? (
        <>
          <RowGroup>
            {sorted.map(({ name }) => (
              <TableSwitch
                key={name}
                spaceId={space.id}
                entity={name}
                current={spaces.find((other) => other.tables.includes(name))}
              />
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

type SwitchProps = {
  spaceId: string;
  /** The space that it is in now. */
  current: Space | undefined;
};

function AppSwitch({ slug, name, ...props }: SwitchProps & { slug: string; name: string }) {
  const params = { id: props.spaceId, slug };
  const change = useMutation((isOn: boolean) => (isOn ? shareApp(params) : unshareApp(params)));
  return <ShareSwitch name={name} change={change} {...props} />;
}

function TableSwitch({ entity, ...props }: SwitchProps & { entity: string }) {
  const params = { id: props.spaceId, entity };
  const change = useMutation((isOn: boolean) => (isOn ? shareTable(params) : unshareTable(params)));
  return <ShareSwitch name={toReadableName(entity)} change={change} {...props} />;
}

function ShareSwitch({
  name,
  spaceId,
  current,
  change,
}: SwitchProps & {
  name: string;
  change: { run: (isOn: boolean) => void; isPending: boolean; error: Error | null };
}) {
  const isHere = current?.id === spaceId;
  return (
    <SwitchRow
      title={name}
      detail={
        current && !isHere ? `Now in ${current.name}. Turn this on to move it here.` : undefined
      }
      isOn={isHere}
      isChanging={change.isPending}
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
