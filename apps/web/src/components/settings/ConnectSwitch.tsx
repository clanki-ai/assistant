import { connectQuery, switchConnect } from "@clanki/client/data/account";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConnectedAccount, ConnectSignIn } from "#/components/settings/ConnectAccount.tsx";
import { SwitchItem } from "#/components/settings/SwitchItem.tsx";

export function ConnectSwitch() {
  const { data: state, error } = useQuery(connectQuery());
  const flip = useMutation(switchConnect);

  return (
    <SwitchItem
      title="Reach Clanki from anywhere with Connect"
      description="Goes over the internet. Connect cannot read your data."
      isOn={state?.isOn}
      isChanging={flip.isPending}
      onChange={flip.run}
    >
      {state?.account === "missing" ? <ConnectSignIn signIn={state.signIn} /> : null}
      {state?.account === "connected" ? <ConnectedAccount /> : null}
      {state?.isOn && state.account !== "missing" ? (
        <p className="text-sm text-muted-foreground" role="status">
          {state.isConnected ? "Your devices can reach this computer." : "Connecting…"}
        </p>
      ) : null}
      <ErrorAlert
        title={state ? "Could not refresh Connect" : "Could not check Connect"}
        error={error}
      />
      <ErrorAlert title="Could not change this" error={flip.error} />
    </SwitchItem>
  );
}
