import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Switch, View } from "react-native";

import {
  notificationsQuery,
  reloadNotifications,
  turnOffNotifications,
  turnOnNotifications,
} from "@clanki/client/data/notifications";
import { useMutation } from "@clanki/client/react";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { RowGroup, RowText } from "#/components/section.tsx";
import { areNotificationsForbidden, getPushToken } from "#/lib/notifications.ts";
import { useColors } from "#/lib/theme.ts";
import { useIsOnScreen } from "#/lib/use-is-on-screen.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

type Registration = { isPending: boolean; error: Error | null };

export default function NotificationsScreen() {
  const colors = useColors();
  const isOnScreen = useIsOnScreen();
  const { data, error, isLoading } = useScreenQuery(notificationsQuery());
  const reload = useMutation(reloadNotifications);
  const turnOn = useMutation(turnOnNotifications);
  const turnOff = useMutation(turnOffNotifications);
  /** Getting the token of this phone, which comes before the server. */
  const [registration, setRegistration] = useState<Registration>({ isPending: false, error: null });
  const [isForbidden, setIsForbidden] = useState(false);
  /** What the user chose last. */
  const [wanted, setWanted] = useState<boolean | null>(null);

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- the user can change it in iOS
  useEffect(() => {
    if (isOnScreen) {
      void areNotificationsForbidden().then(setIsForbidden);
    }
  }, [isOnScreen]);

  const register = async () => {
    setRegistration({ isPending: true, error: null });
    try {
      const token = await getPushToken();
      setIsForbidden(token === null);
      setRegistration({ isPending: false, error: null });
      if (token !== null) {
        turnOn.run(token);
      }
    } catch (error_) {
      setRegistration({
        isPending: false,
        error:
          error_ instanceof Error
            ? error_
            : new Error("This phone gave no reason.", { cause: error_ }),
      });
    }
  };
  const change = (isOn: boolean) => {
    setWanted(isOn);
    turnOn.reset();
    turnOff.reset();
    if (isOn) {
      void register();
    } else {
      setRegistration({ isPending: false, error: null });
      turnOff.run();
    }
  };

  const writeError = turnOn.error ?? turnOff.error;
  // After a lost answer, the server first has to tell what it did. A switch that goes back and forth
  // at once can also get stuck.
  const isChecking = writeError !== null && isLoading && !error;
  const isChanging = registration.isPending || turnOn.isPending || turnOff.isPending || isChecking;
  const changeError =
    isChecking || wanted === data?.isOn ? null : (registration.error ?? writeError);

  const isFirstLoad = !data && !error;

  return (
    <Page>
      <LoadError
        title="Could not load whether notifications are on"
        // One error is enough, below the switch.
        error={data && (isChanging || changeError) ? null : error}
        isRetrying={reload.isPending}
        onRetry={reload.run}
      />
      {data || isFirstLoad ? (
        <RowGroup>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              paddingVertical: 12,
              paddingHorizontal: 16,
              backgroundColor: colors.card,
            }}
          >
            <RowText title="Notify this phone" isMuted={isFirstLoad} />
            {isFirstLoad ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
            <Switch
              accessibilityLabel="Notify this phone"
              value={isChanging ? wanted === true : data?.isOn === true}
              disabled={isChanging || isFirstLoad}
              onValueChange={change}
            />
          </View>
        </RowGroup>
      ) : null}
      {data || isFirstLoad ? (
        <BodyText isMuted>
          When Clanki answers, has a question or needs your approval, or an automation has news.
        </BodyText>
      ) : null}
      {isForbidden && (data?.isOn || wanted) ? (
        <ErrorAlert
          title="iOS does not allow notifications"
          error="Allow them for Clanki in the settings of this phone."
          action={<Button label="Open settings" onPress={() => void Linking.openSettings()} />}
        />
      ) : null}
      <ErrorAlert
        title={wanted ? "Could not turn on notifications" : "Could not turn off notifications"}
        error={changeError}
        action={<Button label="Try again" onPress={() => change(wanted === true)} />}
      />
    </Page>
  );
}
