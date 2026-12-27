import { Copy, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";

import {
  connectQuery,
  createPairingLink,
  deletePairingLink,
  devicesQuery,
  newDevicesQuery,
  phoneAccessQuery,
  savePhoneAddress,
  tailscaleQuery,
} from "@clanki/client/data/account";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConnectSwitch } from "#/components/settings/ConnectSwitch.tsx";
import { QrCode } from "#/components/settings/QrCode.tsx";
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
import { Input } from "@/components/ui/input";

export function PhoneAccess({
  devices,
  isDesktop,
}: {
  devices: readonly Device[];
  isDesktop: boolean;
}) {
  const { data: access, error } = useQuery(phoneAccessQuery());
  const { data: tailscale, error: tailscaleError } = useQuery(isDesktop ? tailscaleQuery() : null);
  const { data: connect } = useQuery(isDesktop ? connectQuery() : null);
  const address = tailscale?.address ?? access?.address ?? null;
  const [known, setKnown] = useState<Set<string> | null>(null);
  const setIsConnecting = (isOpen: boolean) =>
    setKnown(isOpen ? new Set(devices.map(({ id }) => id)) : null);

  return (
    <section className="space-y-3" aria-labelledby="phone-access">
      <h3 id="phone-access" className="font-heading font-medium">
        Phone and other computers
      </h3>
      <ErrorAlert
        title={
          access
            ? "Could not refresh the address for phones"
            : "Could not load the address for phones"
        }
        error={error}
      />
      {access && isDesktop ? (
        <>
          {tailscale ? (
            <TailscaleSwitch />
          ) : (
            <ErrorAlert title="Could not check Tailscale" error={tailscaleError} />
          )}
          {tailscale?.isOn ? (
            address && <p className="text-sm text-muted-foreground">Phones open {address}.</p>
          ) : (
            <AddressForm key={access.address} address={access.address} />
          )}
          <ConnectSwitch />
          <Button size="sm" onClick={() => setIsConnecting(true)}>
            <Smartphone aria-hidden />
            Connect a phone or another computer
          </Button>
          <Dialog open={known !== null} onOpenChange={setIsConnecting}>
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
              {address === null && !connect?.isOn ? (
                <Preparation port={access.port} hasSwitch={Boolean(tailscale)} />
              ) : (
                <Pairing address={connect?.isOn ? null : address} known={known} />
              )}
            </DialogContent>
          </Dialog>
        </>
      ) : null}
      {access && !isDesktop ? (
        <p className="text-sm text-muted-foreground">
          {access.address === null
            ? "To connect a phone or another computer, open Settings in Clanki on the computer that runs it."
            : `Phones open Clanki at ${access.address}. Change this in Settings on the computer that runs Clanki.`}
        </p>
      ) : null}
    </section>
  );
}

function AddressForm({ address }: { address: string | null }) {
  const [text, setText] = useState(address ?? "");
  const save = useMutation(savePhoneAddress);

  return (
    <form
      className="space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        save.run(text.trim() || null);
      }}
    >
      <label className="block space-y-1.5 text-sm">
        <span>Address for phones</span>
        <span className="flex gap-2">
          <Input
            value={text}
            onChange={({ target }) => setText(target.value)}
            placeholder="https://mac.example.ts.net"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
          />
          <Button
            type="submit"
            variant="outline"
            disabled={save.isPending || text.trim() === (address ?? "")}
          >
            Save
          </Button>
        </span>
      </label>
      <ErrorAlert title="Could not save the address" error={save.error} />
    </form>
  );
}

function Preparation({ port, hasSwitch }: { port: number; hasSwitch: boolean }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>Connect a phone or another computer</DialogTitle>
        <DialogDescription>
          Turn on Connect in Settings, or use Tailscale, a private network between your own devices.
          You set it up once.
        </DialogDescription>
      </DialogHeader>
      {hasSwitch ? (
        <>
          <p>Install Tailscale on this computer and on your phone, with the same account.</p>
          <TailscaleSwitch />
        </>
      ) : (
        <ManualSteps port={port} />
      )}
    </>
  );
}

function ManualSteps({ port }: { port: number }) {
  return (
    <>
      <ol className="list-decimal space-y-3 pl-5">
        <li>Install Tailscale on this computer and on your phone, with the same account.</li>
        <li>
          Run this in a terminal on this computer:
          <pre className="mt-1.5 overflow-x-auto rounded-lg bg-muted px-3 py-2 font-mono select-all">
            tailscale serve --bg {port}
          </pre>
          <span className="mt-1.5 block text-muted-foreground">
            Tailscale may ask you to turn on HTTPS. The name of this computer then appears in a
            public list of certificates. Your data does not.
          </span>
        </li>
        <li>Enter the address that starts with https:// from its answer.</li>
      </ol>
      <AddressForm address={null} />
    </>
  );
}

/** Without an address, the code is for Connect. */
function Pairing({ address, known }: { address: string | null; known: Set<string> | null }) {
  const [attempt, setAttempt] = useState(1);
  // Keeps the shared list up to date. Its own data can be from when this was open before.
  const { error } = useQuery(newDevicesQuery());
  const { data: devices } = useQuery(devicesQuery());
  const added = devices?.find(({ id, kind }) => kind !== "desktop" && known?.has(id) === false);

  if (added) {
    return (
      <DialogHeader>
        <DialogTitle>{added.device ?? "The device"} is connected</DialogTitle>
        <DialogDescription>
          If it is not yours, close this and remove it from the list.
        </DialogDescription>
      </DialogHeader>
    );
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>Connect a phone or another computer</DialogTitle>
        <DialogDescription>
          {address === null
            ? "Scan this code with the Clanki app or the camera of your phone. It opens the app, works once, and gives access to all your data."
            : `Scan this code with the Clanki app or the camera of your phone, with Tailscale connected. It opens ${address}, works once, and gives access to all your data.`}
        </DialogDescription>
      </DialogHeader>
      <p className="text-sm">
        On another computer, choose “Connect to a server…” in the Server menu of the Clanki app, and
        paste the link there.
      </p>
      <ErrorAlert title="Could not check whether the device is connected" error={error} />
      <PairingCode key={attempt} onRenew={() => setAttempt(attempt + 1)} />
    </>
  );
}

/** The desktop app refuses its page the clipboard API, because the page shows mail of strangers. */
function copyText(text: string): boolean {
  let hasCopied = false;
  const onCopy = (event: ClipboardEvent) => {
    event.preventDefault();
    event.clipboardData?.setData("text/plain", text);
    hasCopied = event.clipboardData !== null;
  };
  document.addEventListener("copy", onCopy, { once: true, capture: true });
  // oxlint-disable-next-line typescript/no-deprecated -- the desktop app denies what replaces it
  document.execCommand("copy");
  document.removeEventListener("copy", onCopy, { capture: true });
  return hasCopied;
}

function PairingCode({ onRenew }: { onRenew: () => void }) {
  const [link, setLink] = useState<PairingLink | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [hasExpired, setHasExpired] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);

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
      {link ? (
        <>
          <QrCode text={link.href} label="Code that connects a device" />
          <p className="text-muted-foreground">
            Works until{" "}
            {link.expiresAt.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}.
          </p>
          <Button variant="outline" size="sm" onClick={() => setCopied(copyText(link.href))}>
            <Copy aria-hidden />
            {copied ? "Copied" : "Copy link"}
          </Button>
          <ErrorAlert
            title="Could not copy the link"
            error={copied === false ? "Scan the code instead." : null}
          />
        </>
      ) : null}
    </div>
  );
}
