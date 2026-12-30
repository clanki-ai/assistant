import { getRouteApi } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";

import {
  desktopUpdateQuery,
  diskSpaceQuery,
  lookForUpdateQuery,
  switchAutomaticUpdates,
  updateComputer,
} from "@clanki/client/data/account";
import { appUpdateQuery, installAppUpdate } from "@clanki/client/data/desktop";
import { describeDiskSpace } from "@clanki/client/disk-space";
import { type Mutation, useMutation, useQuery } from "@clanki/client/react";
import type { DesktopUpdate } from "@clanki/contracts/api/desktop-update";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { SwitchItem } from "#/components/settings/SwitchItem.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { isDesktopApp } from "#/lib/desktop-app.ts";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";

const RELEASES = "https://github.com/clanki-ai/assistant/releases";

const route = getRouteApi("/_authenticated");

const LicenseList = lazy(async () => {
  const { LicenseList: component } = await import("#/components/settings/LicenseList.tsx");
  return { default: component };
});

export function AboutSection() {
  const { session } = route.useRouteContext();
  const [showsLicenses, setShowsLicenses] = useState(false);

  if (showsLicenses) {
    return (
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading the licenses…</p>}>
        <LicenseList onBack={() => setShowsLicenses(false)} />
      </Suspense>
    );
  }
  return (
    <SettingsGroup title="Clanki">
      {session.kind === "browser" ? null : <Versions />}
      <DiskSpace />
      <Item>
        <ItemContent>
          <ItemTitle>Open source licenses</ItemTitle>
          <ItemDescription>The software that Clanki is built with.</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button variant="outline" size="sm" onClick={() => setShowsLicenses(true)}>
            View
          </Button>
        </ItemActions>
      </Item>
    </SettingsGroup>
  );
}

function DiskSpace() {
  const { data: space, error } = useQuery(diskSpaceQuery());
  return space || error ? (
    <Item>
      <ItemContent>
        <ItemTitle>Disk space</ItemTitle>
        {space ? (
          <ItemDescription>
            {describeDiskSpace(space)} on the computer that runs Clanki.
          </ItemDescription>
        ) : null}
        <ErrorAlert title="Could not load the disk space" error={error} />
      </ItemContent>
    </Item>
  ) : null;
}

/** One when the desktop app runs the server, and otherwise of both. */
function Versions() {
  const app = useQuery(isDesktopApp ? appUpdateQuery() : null);
  const server = useQuery(desktopUpdateQuery());
  useQuery(lookForUpdateQuery());
  const updateApp = useMutation(installAppUpdate);
  const updateServer = useMutation(updateComputer);
  const switchAutomatic = useMutation(switchAutomaticUpdates);
  const isUpdating = updateServer.isPending;

  return (
    <>
      {app.data || app.error ? (
        <Version
          name="This app"
          update={app.data}
          error={app.error}
          install={updateApp}
          onInstall={() => updateApp.run()}
        />
      ) : null}
      {/* It runs from source, without anything that updates it. */}
      {server.data === null ? null : (
        <Version
          name={app.data ? "Clanki" : "Version"}
          update={server.data}
          // It cannot be reached while it restarts.
          error={isUpdating ? null : server.error}
          install={updateServer}
          // The new version can have another page.
          onInstall={() => updateServer.run(undefined, { onSuccess: () => location.reload() })}
        />
      )}
      {server.data?.isAutomatic === undefined ? null : (
        <SwitchItem
          title="Update automatically"
          description="At night, when Clanki is not busy."
          isOn={server.data.isAutomatic}
          isChanging={switchAutomatic.isPending}
          onChange={(isOn) => switchAutomatic.run(isOn)}
        >
          <ErrorAlert title="Could not change automatic updates" error={switchAutomatic.error} />
        </SwitchItem>
      )}
    </>
  );
}

function Version({
  name,
  update,
  error,
  install,
  onInstall,
}: {
  name: string;
  update: DesktopUpdate | null | undefined;
  error: Error | null;
  install: Pick<Mutation<void, void>, "isPending" | "error">;
  onInstall: () => void;
}) {
  return (
    <Item>
      <ItemContent>
        <ItemTitle>
          {name}
          {update?.current ? ` ${update.current}` : null}
        </ItemTitle>
        {update ? (
          <ItemDescription>
            {update.version ? (
              `Version ${update.version} is downloaded.`
            ) : update.isLooking ? (
              "Looking for a newer version…"
            ) : update.current ? (
              // Where the notes of every version are.
              <a href={RELEASES} target="_blank" rel="noopener noreferrer">
                Up to date
              </a>
            ) : (
              "Runs from source. Only an installed app updates itself."
            )}
          </ItemDescription>
        ) : null}
        <ErrorAlert title="Could not load the version" error={error} />
        <ErrorAlert title="Could not finish the update" error={install.error} />
        {update?.hasFailed && !install.isPending && !install.error ? (
          <ErrorAlert
            title="The update did not work"
            error={`Clanki went back to version ${update.current}. Your data is still there.`}
          />
        ) : null}
      </ItemContent>
      {update?.version ? (
        <ItemActions>
          <Button size="sm" disabled={install.isPending} onClick={onInstall}>
            {install.isPending ? "Updating…" : "Restart to update"}
          </Button>
        </ItemActions>
      ) : null}
    </Item>
  );
}
