import { useState } from "react";

import { leaveOtherComputer, openServerChoice } from "@clanki/client/data/desktop";
import { useMutation } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";

/** Only for the desktop app, which has the same choices in its menu. */
export function ServerChoice({ isElsewhere }: { isElsewhere: boolean }) {
  return (
    <SettingsGroup title="Where Clanki runs">
      {isElsewhere ? <Elsewhere /> : <ThisComputer />}
    </SettingsGroup>
  );
}

function ThisComputer() {
  const choose = useMutation(openServerChoice);

  return (
    <Item>
      <ItemContent>
        <ItemTitle>On this computer</ItemTitle>
        <ItemDescription className="line-clamp-none">
          If you already use Clanki on another computer or server, you can connect to that one.
        </ItemDescription>
        <ErrorAlert title="Could not open the window to connect" error={choose.error} />
      </ItemContent>
      <ItemActions>
        <Button variant="outline" size="sm" onClick={() => choose.run()}>
          Connect to my Clanki
        </Button>
      </ItemActions>
    </Item>
  );
}

function Elsewhere() {
  const [isConfirming, setIsConfirming] = useState(false);
  const leave = useMutation(leaveOtherComputer);

  return (
    <Item>
      <ItemContent>
        <ItemTitle>On another computer or server</ItemTitle>
        <ItemDescription className="line-clamp-none">
          You can also run Clanki on this computer, with its own data.
        </ItemDescription>
        <ErrorAlert title="Could not use this computer" error={leave.error} />
      </ItemContent>
      <ItemActions>
        <Button
          variant="outline"
          size="sm"
          disabled={leave.isPending}
          onClick={() => setIsConfirming(true)}
        >
          {leave.isPending ? "Setting up Clanki…" : "Use this computer"}
        </Button>
      </ItemActions>
      <ConfirmDialog
        open={isConfirming}
        onOpenChange={setIsConfirming}
        title="Use this computer?"
        action="Use this computer"
        onConfirm={() => leave.run()}
      >
        You then see the data on this computer. Nothing changes on the other one, but you need a new
        link to connect to it again.
      </ConfirmDialog>
    </Item>
  );
}
