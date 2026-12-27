import { getRouteApi } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";

import { desktopUpdateQuery, installDesktopUpdate } from "@clanki/client/data/account";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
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
      {session.kind === "desktop" ? <AppVersion /> : null}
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

/** Of the desktop app, so only its own window shows it. */
function AppVersion() {
  const { data: update, error } = useQuery(desktopUpdateQuery());
  const install = useMutation(installDesktopUpdate);

  return (
    <Item>
      <ItemContent>
        <ItemTitle>Version{update?.current ? ` ${update.current}` : null}</ItemTitle>
        {update ? (
          <ItemDescription>
            {update.version ? (
              `Version ${update.version} is downloaded.`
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
        <ErrorAlert title="Could not start the update" error={install.error} />
      </ItemContent>
      {update?.version ? (
        <ItemActions>
          <Button size="sm" disabled={install.isPending} onClick={() => install.run()}>
            Restart to update
          </Button>
        </ItemActions>
      ) : null}
    </Item>
  );
}
