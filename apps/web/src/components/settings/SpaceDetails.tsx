import { ArrowLeft } from "lucide-react";
import { type ReactNode, useState } from "react";

import { appsQuery } from "@clanki/client/data/apps";
import { entitiesQuery } from "@clanki/client/data/entities";
import {
  deleteSpace,
  renameSpace,
  shareApp,
  shareTable,
  unshareApp,
  unshareTable,
} from "@clanki/client/data/spaces";
import { useMutation, useQuery } from "@clanki/client/react";
import { toReadableName } from "@clanki/contracts/chats/tool-approval/text";
import type { Space } from "@clanki/contracts/spaces/types";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { NameDialog } from "#/components/settings/NameDialog.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { SpacePeople } from "#/components/settings/SpacePeople.tsx";
import { SwitchItem } from "#/components/settings/SwitchItem.tsx";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";

export function SpaceDetails({
  space,
  spaces,
  problem,
  onBack,
}: {
  space: Space;
  /** All of them, because a table or an app can be in another one. */
  spaces: readonly Space[];
  problem: ReactNode;
  onBack: () => void;
}) {
  const { data: apps, error: appsError } = useQuery(appsQuery());
  const { data: tables, error: tablesError } = useQuery(entitiesQuery());

  return (
    <div className="space-y-6">
      <SettingsGroup
        title={space.name}
        problem={problem}
        action={
          <Button size="sm" variant="outline" onClick={onBack}>
            <ArrowLeft aria-hidden />
            All spaces
          </Button>
        }
      >
        <SpaceName space={space} />
        <DeleteSpace space={space} />
      </SettingsGroup>
      <SpacePeople space={space} />
      <SettingsGroup
        title="Apps"
        description="An app shows guests only data from the tables in this space. Turn those on too."
        problem={
          <ErrorAlert
            title={apps ? "Could not refresh the apps" : "Could not load the apps"}
            error={appsError}
          />
        }
      >
        {apps?.map(({ slug, name }) => (
          <AppSwitch
            key={slug}
            spaceId={space.id}
            slug={slug}
            name={name}
            current={spaces.find((other) => other.apps.some((app) => app.slug === slug))}
          />
        ))}
        {apps?.length === 0 ? (
          <Item className="text-muted-foreground">No apps yet. Ask for one in the chat.</Item>
        ) : null}
        {!apps && !appsError ? <Item className="text-muted-foreground">Loading apps…</Item> : null}
      </SettingsGroup>
      <SettingsGroup
        title="Tables"
        description="Guests see everything in a table that is on."
        problem={
          <ErrorAlert
            title={tables ? "Could not refresh the tables" : "Could not load the tables"}
            error={tablesError}
          />
        }
      >
        {tables
          ?.toSorted((a, b) => a.name.localeCompare(b.name))
          .map(({ name }) => (
            <TableSwitch
              key={name}
              spaceId={space.id}
              entity={name}
              current={spaces.find((other) => other.tables.includes(name))}
            />
          ))}
        {tables?.length === 0 ? (
          <Item className="text-muted-foreground">
            No tables yet. Ask Clanki in the chat to track something.
          </Item>
        ) : null}
        {!tables && !tablesError ? (
          <Item className="text-muted-foreground">Loading tables…</Item>
        ) : null}
      </SettingsGroup>
    </div>
  );
}

function SpaceName({ space: { id, name } }: { space: Space }) {
  const [isRenaming, setIsRenaming] = useState(false);
  const rename = useMutation(renameSpace);
  return (
    <Item>
      <ItemContent className="min-w-0">
        <ItemTitle>Name</ItemTitle>
        <ItemDescription className="line-clamp-none wrap-anywhere">{name}</ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            rename.reset();
            setIsRenaming(true);
          }}
        >
          Rename
        </Button>
      </ItemActions>
      <NameDialog
        open={isRenaming}
        onOpenChange={setIsRenaming}
        title="Rename this space"
        description="Its guests see this name too."
        action="Save"
        initialName={name}
        problem={{ title: "Could not rename the space", error: rename.error }}
        isPending={rename.isPending}
        onSubmit={(next) =>
          rename.run({ id, name: next }, { onSuccess: () => setIsRenaming(false) })
        }
      />
    </Item>
  );
}

function DeleteSpace({ space: { id, name } }: { space: Space }) {
  const [isConfirming, setIsConfirming] = useState(false);
  const remove = useMutation(deleteSpace);
  return (
    <Item>
      <ItemContent>
        <ItemTitle>Delete this space</ItemTitle>
        <ItemDescription className="line-clamp-none">
          You keep its apps and tables, and nobody else sees them any more.
        </ItemDescription>
        <ErrorAlert title="Could not delete the space" error={remove.error} />
      </ItemContent>
      <ItemActions>
        <Button
          variant="outline"
          size="sm"
          disabled={remove.isPending}
          onClick={() => setIsConfirming(true)}
        >
          Delete
        </Button>
      </ItemActions>
      <ConfirmDialog
        open={isConfirming}
        onOpenChange={setIsConfirming}
        title={`Delete ${name}?`}
        action="Delete"
        isDestructive
        onConfirm={() => remove.run(id)}
      >
        Its apps and tables become private again. Its people are removed, and lose access at once.
      </ConfirmDialog>
    </Item>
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
    <SwitchItem
      title={name}
      description={
        current && !isHere ? `Now in ${current.name}. Turn this on to move it here.` : undefined
      }
      isOn={isHere}
      isChanging={change.isPending}
      onChange={change.run}
    >
      <ErrorAlert title="Could not change this" error={change.error} />
    </SwitchItem>
  );
}
