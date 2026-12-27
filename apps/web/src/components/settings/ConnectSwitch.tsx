import { useId, useState } from "react";

import { connectQuery, switchConnect } from "@clanki/client/data/account";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConnectedAccount, ConnectSignIn } from "#/components/settings/ConnectAccount.tsx";
import { Switch } from "@/components/ui/switch";

export function ConnectSwitch() {
  const id = useId();
  const { data: state, error } = useQuery(connectQuery());
  const flip = useMutation(switchConnect);
  const [wanted, setWanted] = useState(false);

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="flex items-start justify-between gap-4 text-sm">
        <span className="space-y-1">
          <span className="block">Reach Clanki from anywhere with Connect</span>
          <span className="block text-muted-foreground">
            Your devices reach this computer through a relay on the internet, without Tailscale.
            Everything is encrypted between your device and this computer, so the relay cannot read
            it. After you turn this off and on again, connected devices still have access. Remove
            them in the list of devices to end it.
          </span>
        </span>
        <Switch
          id={id}
          className="mt-0.5"
          checked={flip.isPending ? wanted : (state?.isOn ?? false)}
          disabled={!state || flip.isPending}
          onCheckedChange={(isOn) => {
            setWanted(isOn);
            flip.run(isOn);
          }}
        />
      </label>
      {state?.account === "missing" ? <ConnectSignIn signIn={state.signIn} /> : null}
      {state?.account === "connected" ? <ConnectedAccount /> : null}
      {state?.isOn && state.account !== "missing" ? (
        <p className="text-sm text-muted-foreground" role="status">
          {state.isConnected
            ? "Connected to the relay."
            : "Not connected to the relay yet. Clanki keeps trying."}
        </p>
      ) : null}
      <ErrorAlert
        title={state ? "Could not refresh Connect" : "Could not check Connect"}
        error={error}
      />
      <ErrorAlert title="Could not change this" error={flip.error} />
    </div>
  );
}
