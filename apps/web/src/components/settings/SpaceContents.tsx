import { useState } from "react";

import { appsQuery } from "@clanki/client/data/apps";
import { entitiesQuery } from "@clanki/client/data/entities";
import { shareApp, shareTable, unshareApp, unshareTable } from "@clanki/client/data/spaces";
import { useMutation, useQuery } from "@clanki/client/react";
import {
  describeApp,
  describeMoves,
  describePlace,
  joinReaders,
} from "@clanki/client/space-tables";
import type { AppSummary } from "@clanki/contracts/apps/types";
import { toReadableName } from "@clanki/contracts/names";
import type { Space } from "@clanki/contracts/spaces/types";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { SwitchItem } from "#/components/settings/SwitchItem.tsx";
import { Button } from "@/components/ui/button";
import { Item } from "@/components/ui/item";

type ContentsProps = {
  space: Space;
  /** All of them, because a table or an app can be in another one. */
  spaces: readonly Space[];
};

/** Which apps and tables are in a space. */
export function SpaceContents(props: ContentsProps) {
  const { data: apps, error: appsError } = useQuery(appsQuery());
  const { data: tables, error: tablesError } = useQuery(entitiesQuery());

  return (
    <>
      <SettingsGroup
        title="Apps"
        problem={
          <ErrorAlert
            title={apps ? "Could not refresh the apps" : "Could not load the apps"}
            error={appsError}
          />
        }
      >
        {apps ? apps.map((app) => <AppSwitch key={app.slug} app={app} {...props} />) : null}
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
          ? tables
              .toSorted((a, b) => a.name.localeCompare(b.name))
              .map(({ name }) => <TableSwitch key={name} entity={name} {...props} />)
          : null}
        {tables?.length === 0 ? (
          <Item className="text-muted-foreground">
            No tables yet. Ask Clanki in the chat to track something.
          </Item>
        ) : null}
        {!tables && !tablesError ? (
          <Item className="text-muted-foreground">Loading tables…</Item>
        ) : null}
      </SettingsGroup>
    </>
  );
}

/** The tables that the app reads follow it. */
function AppSwitch({ app, space, spaces }: ContentsProps & { app: AppSummary }) {
  const { slug, name, tables } = app;
  const params = { id: space.id, slug };
  const [isAsking, setIsAsking] = useState(false);
  const change = useMutation((isOn: boolean) => (isOn ? shareApp(params) : unshareApp(params)));
  // Apart from the switch, which stays on meanwhile.
  const add = useMutation(shareApp);
  const current = spaces.find((other) => other.apps.some((shared) => shared.slug === slug));
  const isHere = current?.id === space.id;
  const isMissingSome = tables.some((table) => !space.tables.includes(table));
  const moves = describeMoves(tables, space, spaces);
  const share = () => {
    if (isHere) {
      add.run(params);
    } else {
      change.run(true);
    }
  };
  const askOrShare = () => {
    if (moves === null) {
      share();
    } else {
      setIsAsking(true);
    }
  };

  return (
    <SwitchItem
      title={name}
      description={describeApp(app, space, current)}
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
        <Button
          variant="outline"
          size="sm"
          aria-label={`Share all data of ${name}`}
          disabled={add.isPending}
          onClick={askOrShare}
        >
          Share this too
        </Button>
      ) : null}
      <ErrorAlert title="Could not change this" error={change.error} />
      <ErrorAlert title="Could not share the data" error={add.error} />
      <ConfirmDialog
        open={isAsking}
        onOpenChange={setIsAsking}
        title={`Move the data of ${name}?`}
        action="Move and share"
        onConfirm={share}
      >
        {moves}
      </ConfirmDialog>
    </SwitchItem>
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
    <SwitchItem
      title={toReadableName(entity)}
      description={isHere ? (readers ? `Used by ${readers}` : undefined) : describePlace(current)}
      isOn={isHere}
      isChanging={change.isPending}
      isLocked={readers !== ""}
      onChange={change.run}
    >
      <ErrorAlert title="Could not change this" error={change.error} />
    </SwitchItem>
  );
}
