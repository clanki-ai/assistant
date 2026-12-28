import { Plus } from "lucide-react";
import { useState } from "react";

import { createSpace, spacesQuery } from "@clanki/client/data/spaces";
import { useMutation, useQuery } from "@clanki/client/react";
import { toReadableName } from "@clanki/contracts/chats/tool-approval/text";
import type { Space } from "@clanki/contracts/spaces/types";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { NameDialog } from "#/components/settings/NameDialog.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { SpaceDetails } from "#/components/settings/SpaceDetails.tsx";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";

export function SharingSection() {
  const { data: spaces, error } = useQuery(spacesQuery());
  const [openedId, setOpenedId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const create = useMutation(createSpace);
  const opened = spaces?.find(({ id }) => id === openedId);
  const problem = (
    <ErrorAlert
      title={spaces ? "Could not refresh the spaces" : "Could not load the spaces"}
      error={error}
    />
  );

  if (spaces && opened) {
    return (
      <SpaceDetails
        key={opened.id}
        space={opened}
        spaces={spaces}
        problem={problem}
        onBack={() => setOpenedId(null)}
      />
    );
  }
  return (
    <SettingsGroup
      title="Spaces"
      description="Share apps and tables with people around you. They only see what is in their space, and cannot change anything or chat with Clanki."
      role="list"
      problem={problem}
      action={
        <Button
          size="sm"
          onClick={() => {
            create.reset();
            setIsAdding(true);
          }}
        >
          <Plus aria-hidden />
          New space
        </Button>
      }
    >
      {spaces?.map((space) => (
        <SpaceItem key={space.id} space={space} onOpen={() => setOpenedId(space.id)} />
      ))}
      {spaces?.length === 0 ? (
        <Item role="listitem" className="text-muted-foreground">
          No spaces yet. Make one for your family, for example.
        </Item>
      ) : null}
      {!spaces && !error ? (
        <Item role="listitem" className="text-muted-foreground">
          Loading spaces…
        </Item>
      ) : null}
      <NameDialog
        open={isAdding}
        onOpenChange={setIsAdding}
        title="New space"
        description="Next, you choose what is in it and who can see it."
        action="Make space"
        problem={{ title: "Could not make the space", error: create.error }}
        isPending={create.isPending}
        onSubmit={(name) =>
          create.run(name, {
            onSuccess: ({ id }) => {
              setIsAdding(false);
              setOpenedId(id);
            },
          })
        }
      />
    </SettingsGroup>
  );
}

function SpaceItem({ space, onOpen }: { space: Space; onOpen: () => void }) {
  const contents = [
    { label: "People", names: space.members.map(({ name }) => name) },
    { label: "Apps", names: space.apps.map(({ name }) => name) },
    { label: "Tables", names: space.tables.map((name) => toReadableName(name)) },
  ];
  return (
    <Item role="listitem">
      <ItemContent className="min-w-0">
        <ItemTitle className="line-clamp-none wrap-anywhere">{space.name}</ItemTitle>
        {contents.map(({ label, names }) => (
          <ItemDescription key={label} className="wrap-anywhere">
            {label}: {names.length > 0 ? names.join(", ") : "none"}
          </ItemDescription>
        ))}
      </ItemContent>
      <ItemActions>
        <Button variant="outline" size="sm" aria-label={`Open ${space.name}`} onClick={onOpen}>
          Open
        </Button>
      </ItemActions>
    </Item>
  );
}
