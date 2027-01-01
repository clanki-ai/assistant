import { getRouteApi } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";

import {
  diskSpaceQuery,
  lookForUpdateQuery,
  switchAutomaticUpdates,
} from "@clanki/client/data/account";
import { lookForAppUpdateQuery } from "@clanki/client/data/desktop";
import {
  ERROR_REPORTS_DESCRIPTION,
  errorReportsQuery,
  switchErrorReports,
} from "@clanki/client/data/error-reports";
import { describeDiskSpace } from "@clanki/client/disk-space";
import { useMutation, useQuery } from "@clanki/client/react";
import type { DesktopUpdate } from "@clanki/contracts/api/desktop-update";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { SwitchItem } from "#/components/settings/SwitchItem.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { useUpdates } from "#/hooks/use-updates.ts";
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
  const { server, app, ready, isUpdating, updateError, install } = useUpdates(session.kind);
  const [showsLicenses, setShowsLicenses] = useState(false);

  if (showsLicenses) {
    return (
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading the licenses…</p>}>
        <LicenseList onBack={() => setShowsLicenses(false)} />
      </Suspense>
    );
  }
  return (
    <SettingsGroup
      title="Clanki"
      action={
        ready ? (
          <Button size="sm" disabled={isUpdating} onClick={install}>
            {isUpdating ? "Updating…" : "Restart to update"}
          </Button>
        ) : null
      }
      problem={<ErrorAlert title="Could not finish the update" error={updateError} />}
    >
      {session.kind === "browser" ? null : <Versions server={server} app={app} />}
      <DiskSpace />
      <ErrorReports />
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

function ErrorReports() {
  const { data: reports, error } = useQuery(errorReportsQuery());
  const choose = useMutation(switchErrorReports);
  // Whoever built this Clanki collects none.
  if (error === null && !reports?.dsn) {
    return null;
  }
  return (
    <SwitchItem
      title="Send error reports"
      description={ERROR_REPORTS_DESCRIPTION}
      isOn={reports ? (reports.isOn ?? false) : undefined}
      isChanging={choose.isPending}
      onChange={(isOn) => choose.run(isOn)}
    >
      <ErrorAlert title="Could not load this setting" error={error} />
      <ErrorAlert title="Could not change error reports" error={choose.error} />
    </SwitchItem>
  );
}

/** Of the server, and in the desktop app also of that. */
function Versions({ server, app }: Pick<ReturnType<typeof useUpdates>, "server" | "app">) {
  useQuery(lookForUpdateQuery());
  useQuery(isDesktopApp ? lookForAppUpdateQuery() : null);
  const switchAutomatic = useMutation(switchAutomaticUpdates);

  return (
    <>
      {app.data || app.error ? <Version name="This app" {...app} /> : null}
      {/* It runs from source, without anything that updates it. */}
      {server.data === null ? null : <Version name={app.data ? "Clanki" : "Version"} {...server} />}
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
  data: update,
  error,
}: {
  name: string;
  data: DesktopUpdate | null | undefined;
  error: Error | null;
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
        {update?.hasFailed ? (
          <ErrorAlert
            title="The update did not work"
            error={`Clanki went back to version ${update.current}. Your data is still there.`}
          />
        ) : null}
      </ItemContent>
    </Item>
  );
}
