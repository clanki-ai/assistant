import { getRouteApi } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { useState } from "react";

import { devicesQuery, getDeviceName, removeDevice } from "@clanki/client/data/account";
import { signOut } from "@clanki/client/data/session";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { PhoneAccess } from "#/components/settings/PhoneAccess.tsx";
import { ServerChoice } from "#/components/settings/ServerChoice.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { TimeZone } from "#/components/settings/TimeZone.tsx";
import { isDesktopApp } from "#/lib/desktop-app.ts";
import { formatEntityDate } from "#/lib/entities/display.ts";
import type { Device } from "@clanki/contracts/api/devices";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";

const route = getRouteApi("/_authenticated");
const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function AccountSection() {
  const { session } = route.useRouteContext();
  const { data: devices, error } = useQuery(devicesQuery());
  const leave = useMutation(signOut);
  const [isConfirming, setIsConfirming] = useState(false);

  return (
    <div className="space-y-6">
      <ErrorAlert title="Could not sign out" error={leave.error} />
      {isDesktopApp ? <ServerChoice isElsewhere={session.kind === "app"} /> : null}
      {devices ? <PhoneAccess devices={devices} kind={session.kind} /> : null}
      <TimeZone />
      <SettingsGroup
        title="Devices with access"
        role="list"
        problem={
          <ErrorAlert
            title={devices ? "Could not refresh the devices" : "Could not load the devices"}
            error={error}
          />
        }
      >
        {devices?.map((device) => (
          <DeviceItem
            key={device.id}
            device={device}
            isLeaving={leave.isPending}
            onSignOut={() => leave.run({})}
          />
        ))}
        <Item role="listitem">
          <ItemContent>
            <ItemTitle>All devices</ItemTitle>
            <ItemDescription className="line-clamp-none">
              Every device then needs a new link, except the desktop app on the computer that runs
              Clanki.
            </ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button
              variant="outline"
              size="sm"
              disabled={leave.isPending}
              onClick={() => setIsConfirming(true)}
            >
              <LogOut aria-hidden />
              Sign out everywhere
            </Button>
          </ItemActions>
          <ConfirmDialog
            open={isConfirming}
            onOpenChange={setIsConfirming}
            title="Sign out everywhere?"
            action="Sign out everywhere"
            onConfirm={() => leave.run({ everywhere: true })}
          >
            Your phone and other computers then need a new link.
          </ConfirmDialog>
        </Item>
      </SettingsGroup>
    </div>
  );
}

function DeviceItem({
  device,
  isLeaving,
  onSignOut,
}: {
  device: Device;
  isLeaving: boolean;
  onSignOut: () => void;
}) {
  const [isConfirming, setIsConfirming] = useState(false);
  const remove = useMutation(removeDevice);
  const name = getDeviceName(device);

  return (
    <Item role="listitem">
      <ItemContent>
        <ItemTitle>
          {name}
          {device.isCurrent ? <Badge variant="secondary">This device</Badge> : null}
        </ItemTitle>
        <ItemDescription>
          Added {formatEntityDate(device.createdAt)} · Last used {day.format(device.lastUsedAt)}
        </ItemDescription>
        <ErrorAlert title={`Could not remove ${name}`} error={remove.error} />
      </ItemContent>
      {/* The desktop app would open a new session at once. */}
      {device.kind === "desktop" ? null : (
        <ItemActions>
          {device.isCurrent ? (
            <Button variant="outline" size="sm" disabled={isLeaving} onClick={onSignOut}>
              <LogOut aria-hidden />
              Sign out
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              aria-label={`Remove ${name}`}
              disabled={remove.isPending}
              onClick={() => setIsConfirming(true)}
            >
              Remove
            </Button>
          )}
        </ItemActions>
      )}
      <ConfirmDialog
        open={isConfirming}
        onOpenChange={setIsConfirming}
        title={`Remove ${name}?`}
        action="Remove"
        isDestructive
        onConfirm={() => remove.run(device.id)}
      >
        It loses access at once.
      </ConfirmDialog>
    </Item>
  );
}
