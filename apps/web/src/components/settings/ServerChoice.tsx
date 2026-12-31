import { useState } from "react";

import {
  leaveOtherComputer,
  loginStartQuery,
  openServerChoice,
  switchLoginStart,
} from "@clanki/client/data/desktop";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { SwitchItem } from "#/components/settings/SwitchItem.tsx";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";

/** Only for the desktop app, which has the same choices in its menu. */
export function ServerChoice({ isElsewhere }: { isElsewhere: boolean }) {
  return (
    <SettingsGroup title="Where Clanki runs">
      {isElsewhere ? (
        <Elsewhere />
      ) : (
        <>
          <ThisComputer />
          <LoginStart />
        </>
      )}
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

function LoginStart() {
  const { data: state, error } = useQuery(loginStartQuery());
  const flip = useMutation(switchLoginStart);

  return state === null ? null : (
    <SwitchItem
      title="Start when you log in"
      description="Your automations and phone then also work after a restart. No window opens."
      isOn={state?.isOn}
      isChanging={flip.isPending}
      onChange={flip.run}
    >
      <ErrorAlert title="Could not check this" error={error} />
      <ErrorAlert title="Could not change this" error={flip.error} />
    </SwitchItem>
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
          {leave.isPending ? "Starting Clanki…" : "Use this computer"}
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
