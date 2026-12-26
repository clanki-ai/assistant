import { getRouteApi } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { useState } from "react";

import { devicesQuery, removeDevice } from "@clanki/client/data/account";
import { signOut } from "@clanki/client/data/session";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { PhoneAccess } from "#/components/settings/PhoneAccess.tsx";
import { formatEntityDate } from "#/lib/entities/display.ts";
import type { Device } from "@clanki/contracts/api/devices";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";

const route = getRouteApi("/_authenticated");
const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function getName({ kind, device }: Device): string {
  return kind === "desktop" ? "Desktop app" : (device ?? "Browser");
}

export function AccountSection() {
  const { session } = route.useRouteContext();
  const { data: devices, error } = useQuery(devicesQuery());
  // Ends the session, and `SessionGuard` then leaves the app.
  const leave = useMutation(signOut);

  return (
    <div className="space-y-6">
      <ErrorAlert title="Could not sign out" error={leave.error} />
      {devices ? <PhoneAccess devices={devices} isDesktop={session.kind === "desktop"} /> : null}
      <section className="space-y-3" aria-labelledby="devices">
        <h3 id="devices" className="font-heading font-medium">
          Devices with access
        </h3>
        <ErrorAlert
          title={devices ? "Could not refresh the devices" : "Could not load the devices"}
          error={error}
        />
        <ItemGroup>
          {devices?.map((device) => (
            <DeviceItem
              key={device.id}
              device={device}
              isLeaving={leave.isPending}
              onSignOut={() => leave.run({})}
            />
          ))}
        </ItemGroup>
      </section>
      <div className="space-y-2">
        <Button
          variant="outline"
          size="sm"
          disabled={leave.isPending}
          onClick={() => leave.run({ everywhere: true })}
        >
          <LogOut aria-hidden />
          Sign out everywhere
        </Button>
        <p className="text-sm text-muted-foreground">
          Every browser and phone then needs a new link. The desktop app on the computer that runs
          Clanki opens again by itself.
        </p>
      </div>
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
  const name = getName(device);

  return (
    <Item variant="outline" role="listitem">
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
      <AlertDialog open={isConfirming} onOpenChange={setIsConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
            <AlertDialogDescription>
              It loses access to Clanki at once. To use it again, connect it again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setIsConfirming(false);
                remove.run(device.id);
              }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Item>
  );
}
