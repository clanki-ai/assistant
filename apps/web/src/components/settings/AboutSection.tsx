import { desktopUpdateQuery, installDesktopUpdate } from "@clanki/client/data/account";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Button } from "@/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";

const RELEASES = "https://github.com/clanki-ai/assistant/releases";

/** Of the desktop app, so only its own window has this section. */
export function AboutSection() {
  const { data: update, error } = useQuery(desktopUpdateQuery());
  const install = useMutation(installDesktopUpdate);

  return (
    <div className="space-y-3">
      <ErrorAlert title="Could not load the version" error={error} />
      <ErrorAlert title="Could not start the update" error={install.error} />
      {update ? (
        <ItemGroup>
          <Item>
            <ItemContent>
              <ItemTitle>
                {update.current ? `Clanki ${update.current}` : "Clanki from source"}
              </ItemTitle>
              <ItemDescription>
                {update.version ? (
                  `Version ${update.version} is downloaded.`
                ) : update.current ? (
                  // Where the notes of every version are.
                  <a href={RELEASES} target="_blank" rel="noopener noreferrer">
                    Up to date
                  </a>
                ) : (
                  "Only an installed app updates itself."
                )}
              </ItemDescription>
            </ItemContent>
            {update.version ? (
              <ItemActions>
                <Button disabled={install.isPending} onClick={() => install.run()}>
                  Restart to update
                </Button>
              </ItemActions>
            ) : null}
          </Item>
        </ItemGroup>
      ) : null}
    </div>
  );
}
