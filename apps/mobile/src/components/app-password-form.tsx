import { useEffect, useEffectEvent, useState } from "react";
import { Keyboard, View } from "react-native";

import { useMutation } from "@clanki/client/react";
import type { SyncedServiceInfo } from "@clanki/client/synced-services";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { OpenPage } from "#/components/open-page.tsx";
import { TextField } from "#/components/text-field.tsx";

type AppPasswordFormProps = {
  service: SyncedServiceInfo;
  /** Of the account that needs a new password. */
  knownAddress: string | null;
};

export function AppPasswordForm({ service, knownAddress }: AppPasswordFormProps) {
  const { name, vendor, password } = service;
  const [address, setAddress] = useState(knownAddress ?? "");
  const [key, setKey] = useState("");
  const connect = useMutation(service.connect);
  const canConnect = !connect.isPending && address.trim() !== "" && key.trim() !== "";
  const submit = () => {
    if (canConnect) {
      // The keyboard can cover the error.
      Keyboard.dismiss();
      connect.run({ address, key });
    }
  };
  const stopWaiting = useEffectEvent(() => connect.cancel());

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- ends the request with the form
  useEffect(() => () => stopWaiting(), []);

  return (
    <View style={{ gap: 24 }}>
      <View style={{ gap: 12 }}>
        <BodyText>{`1. ${service.addressLabel}`}</BodyText>
        <TextField
          accessibilityLabel={service.addressLabel}
          placeholder={service.addressExample}
          keyboardType="email-address"
          editable={knownAddress === null}
          value={address}
          onChangeText={setAddress}
        />
      </View>
      <View style={{ gap: 12 }}>
        <BodyText>{`2. Make an ${password.name} at ${vendor}`}</BodyText>
        <BodyText isMuted>{password.steps}</BodyText>
        <OpenPage label={`Open ${vendor}’s page`} url={password.url} />
        <BodyText isMuted>
          {[password.help.problem, password.help.action, "first.", password.help.note]
            .filter(Boolean)
            .join(" ")}
        </BodyText>
        <OpenPage label="Show me how" url={password.help.url} />
      </View>
      <View style={{ gap: 12 }}>
        <BodyText>{`3. Paste the ${password.name}`}</BodyText>
        <TextField
          accessibilityLabel={`The ${password.name}`}
          placeholder={password.example}
          secureTextEntry
          value={key}
          onChangeText={setKey}
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        <BodyText isMuted>
          {`${password.access} Clanki only reads, and stores the password encrypted. To take it back, delete it on the same page of ${vendor}.`}
        </BodyText>
        <ErrorAlert title={`Could not connect ${name}`} error={connect.error} />
        <Button
          isPrimary
          label={connect.isPending ? `Checking with ${vendor}…` : `Connect ${name}`}
          isDisabled={!canConnect}
          onPress={submit}
        />
      </View>
    </View>
  );
}
