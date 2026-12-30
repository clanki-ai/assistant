import { Check, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";

import {
  connectQuery,
  createPairingLink,
  deletePairingLink,
  devicesQuery,
  tailscaleQuery,
  usesTailscale,
} from "@clanki/client/data/account";
import { useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConnectSwitch } from "#/components/settings/ConnectSwitch.tsx";
import { LinkCode } from "#/components/settings/LinkCode.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { TailscaleSwitch } from "#/components/settings/TailscaleSwitch.tsx";
import { client } from "#/lib/client.ts";
import type { Device, PairingLink } from "@clanki/contracts/api/devices";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";

export function PhoneAccess({
  devices,
  kind,
}: {
  devices: readonly Device[];
  /** Of the session: "app" is a desktop app that is connected to another computer. */
  kind: Device["kind"];
}) {
  const isDesktop = kind === "desktop";
  const canConnect = kind !== "browser";
  const { data: tailscale, error: tailscaleError } = useQuery(isDesktop ? tailscaleQuery() : null);
  const { data: connect } = useQuery(isDesktop ? connectQuery() : null);
  const address = tailscale?.address ?? null;
  // Without an account, Connect refuses this computer, so its code would not work.
  const usesConnect = connect?.isOn === true && connect.account !== "missing";
  const [known, setKnown] = useState<Set<string> | null>(null);
  const setIsConnecting = (isOpen: boolean) =>
    setKnown(isOpen ? new Set(devices.map(({ id }) => id)) : null);

  return (
    <SettingsGroup
      title="Phone and other computers"
      problem={
        tailscale ? null : <ErrorAlert title="Could not check Tailscale" error={tailscaleError} />
      }
    >
      {isDesktop ? (
        <>
          {tailscale ? <TailscaleSwitch /> : null}
          <ConnectSwitch />
        </>
      ) : null}
      <Item>
        <ItemContent>
          <ItemTitle className="line-clamp-none">Connect a phone or another computer</ItemTitle>
          <ItemDescription className="line-clamp-none">
            {canConnect
              ? "With a code that you scan, or a link that you paste."
              : "Open Settings in the Clanki app."}
          </ItemDescription>
        </ItemContent>
        {canConnect ? (
          <ItemActions>
            <Button size="sm" onClick={() => setIsConnecting(true)}>
              <Smartphone aria-hidden />
              Connect
            </Button>
          </ItemActions>
        ) : null}
        <Dialog open={known !== null} onOpenChange={setIsConnecting}>
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
            {isDesktop && address === null && !usesConnect ? (
              <Preparation hasTailscale={Boolean(tailscale)} />
            ) : (
              <Pairing known={known} />
            )}
          </DialogContent>
        </Dialog>
      </Item>
    </SettingsGroup>
  );
}

function Preparation({ hasTailscale }: { hasTailscale: boolean }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>Connect a phone or another computer</DialogTitle>
        <DialogDescription>Your other device needs a way to reach this computer.</DialogDescription>
      </DialogHeader>
      <ItemGroup>
        <ConnectSwitch />
      </ItemGroup>
      {hasTailscale ? (
        <>
          <p>
            Or install Tailscale on this computer and on the other device, with the same account,
            and turn this on:
          </p>
          <ItemGroup>
            <TailscaleSwitch />
          </ItemGroup>
        </>
      ) : null}
    </>
  );
}

function Pairing({ known }: { known: Set<string> | null }) {
  const [attempt, setAttempt] = useState(1);
  const { data: devices, error } = useQuery(devicesQuery());
  const added = devices?.find(({ id, kind }) => kind !== "desktop" && known?.has(id) === false);

  if (added) {
    return (
      <div className="flex flex-col items-center gap-3 pt-4 text-center">
        <span className="flex size-12 animate-in items-center justify-center rounded-full bg-success/25 duration-360 ease-spring fade-in-0 zoom-in-70 motion-reduce:zoom-in-100">
          <Check className="size-6" aria-hidden />
        </span>
        <DialogHeader className="animate-in delay-60 duration-200 ease-out fill-mode-backwards fade-in-0">
          <DialogTitle>{added.device ?? "The device"} is connected</DialogTitle>
          <DialogDescription>
            If it is not yours, close this and remove it from the list.
          </DialogDescription>
        </DialogHeader>
      </div>
    );
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>Connect a phone or another computer</DialogTitle>
        <DialogDescription>
          Scan this code with your phone. It works once, and gives access to all your data.
        </DialogDescription>
      </DialogHeader>
      <p className="text-sm">
        On another computer, choose “Connect to my Clanki” in the Clanki app, at the first start or
        in the Connection menu, and paste the link there.
      </p>
      <ErrorAlert title="Could not check whether the device is connected" error={error} />
      <PairingCode key={attempt} onRenew={() => setAttempt(attempt + 1)} />
    </>
  );
}

function PairingCode({ onRenew }: { onRenew: () => void }) {
  const [link, setLink] = useState<PairingLink | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [hasExpired, setHasExpired] = useState(false);

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- holds a link on the server while its code is on screen
  useEffect(() => {
    let hasLeft = false;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const created = client.run(createPairingLink);
    const show = async () => {
      try {
        const next = await created;
        if (!hasLeft) {
          setLink(next);
          expiry = setTimeout(() => setHasExpired(true), next.expiresAt.getTime() - Date.now());
        }
      } catch (error_) {
        if (!hasLeft) {
          setError(error_ instanceof Error ? error_ : new Error("Could not make a code"));
        }
      }
    };
    void show();
    // When this fails, the link still ends by itself.
    const remove = () =>
      void created.then(({ id }) => client.run(deletePairingLink(id))).catch(() => {});
    // React does not clean up when the window closes, and Electron then drops requests from `pagehide`.
    window.addEventListener("beforeunload", remove);
    window.addEventListener("pagehide", remove);
    return () => {
      hasLeft = true;
      clearTimeout(expiry);
      window.removeEventListener("beforeunload", remove);
      window.removeEventListener("pagehide", remove);
      remove();
    };
  }, []);

  if (error || hasExpired) {
    return (
      <div className="space-y-3">
        <ErrorAlert title="Could not make a code" error={error} />
        {hasExpired ? <p>The code has expired.</p> : null}
        <Button onClick={onRenew}>New code</Button>
      </div>
    );
  }
  return (
    <div className="flex min-h-64 flex-col items-center gap-3">
      {link && usesTailscale(link) ? (
        <p className="text-sm">Connect Tailscale on the other device first.</p>
      ) : null}
      {link ? (
        <LinkCode
          href={link.href}
          label="Code that connects a device"
          worksUntil={link.expiresAt.toLocaleTimeString(undefined, {
            hour: "2-digit",
            minute: "2-digit",
          })}
        />
      ) : null}
    </div>
  );
}
