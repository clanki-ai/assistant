import { useRouter } from "expo-router";
import { ActivityIndicator } from "react-native";

import { createSpace, spacesQuery } from "@clanki/client/data/spaces";
import { useMutation } from "@clanki/client/react";
import { toReadableName } from "@clanki/contracts/chats/tool-approval/text";
import type { Space } from "@clanki/contracts/spaces/types";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { ActionRow, RowGroup, Section } from "#/components/section.tsx";
import { askName } from "#/lib/ask.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function SharingScreen() {
  const router = useRouter();
  const { data: spaces, error, reload, isReloading } = useScreenQuery(spacesQuery());
  const create = useMutation(createSpace);
  const open = (spaceId: string) =>
    router.push({ pathname: "/settings/sharing/[spaceId]", params: { spaceId } });

  return (
    <Page>
      {!spaces && !error ? <ActivityIndicator accessibilityLabel="Loading the spaces" /> : null}
      <LoadError
        title={spaces ? "Could not refresh the spaces" : "Could not load the spaces"}
        error={error}
        isRetrying={isReloading}
        onRetry={reload}
      />
      <ErrorAlert title="Could not make the space" error={create.error} />
      {spaces ? (
        <Section
          title="Spaces"
          hint={`${spaces.length === 0 ? "You share nothing yet. " : ""}Share apps and tables with your family, for example. People only see what is in their space, and cannot change anything or chat with Clanki.`}
        >
          <RowGroup>
            {spaces.map((space) => (
              <ActionRow
                key={space.id}
                isLink
                title={space.name}
                detail={describeContents(space)}
                onPress={() => open(space.id)}
              />
            ))}
            <ActionRow
              icon="plus"
              title={create.isPending ? "Making the space…" : "New space"}
              isDisabled={create.isPending}
              onPress={() =>
                askName({
                  title: "New space",
                  message: "Next, you choose what is in it and who can see it.",
                  action: "Make space",
                  onName: (name) => create.run(name, { onSuccess: ({ id }) => open(id) }),
                })
              }
            />
          </RowGroup>
        </Section>
      ) : null}
    </Page>
  );
}

const describeContents = ({ members, apps, tables }: Space) =>
  [
    { label: "People", names: members.map(({ name }) => name) },
    { label: "Apps", names: apps.map(({ name }) => name) },
    { label: "Tables", names: tables.map((name) => toReadableName(name)) },
  ]
    .map(({ label, names }) => `${label}: ${names.length > 0 ? names.join(", ") : "none"}`)
    .join("\n");
