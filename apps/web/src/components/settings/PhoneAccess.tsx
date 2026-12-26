import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import type { z } from "zod";

import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { QrCode } from "#/components/settings/QrCode.tsx";
import { TailscaleSwitch } from "#/components/settings/TailscaleSwitch.tsx";
import {
  createPairingLink,
  deletePairingLink,
  devicesQueryOptions,
  phoneAccessQueryOptions,
  savePhoneAddress,
  tailscaleQueryOptions,
} from "#/lib/devices.ts";
import type { Device, pairingLinkSchema } from "@clanki/contracts/api/devices";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type PairingLink = z.infer<typeof pairingLinkSchema>;

/** Where phones find this Clanki. Only the desktop app changes that, and lets phones in. */
export function PhoneAccess({ devices, isDesktop }: { devices: Device[]; isDesktop: boolean }) {
  const { data: access, error } = useQuery(phoneAccessQueryOptions);
  const { data: tailscale, error: tailscaleError } = useQuery({
    ...tailscaleQueryOptions,
    enabled: isDesktop,
  });
  const address = tailscale?.address ?? access?.address ?? null;
  /** The devices there were when the dialog opened. Null while it is closed. */
  const [known, setKnown] = useState<Set<string> | null>(null);
  const setIsConnecting = (isOpen: boolean) =>
    setKnown(isOpen ? new Set(devices.map(({ id }) => id)) : null);

  return (
    <section className="space-y-3" aria-labelledby="phone-access">
      <h3 id="phone-access" className="font-heading font-medium">
        Phone
      </h3>
      <ErrorAlert title="Could not load the address for phones" error={error} />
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
          <Button size="sm" onClick={() => setIsConnecting(true)}>
            <Smartphone aria-hidden />
            Connect a phone
          </Button>
          <Dialog open={known !== null} onOpenChange={setIsConnecting}>
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
              {address === null ? (
                <Preparation port={access.port} hasSwitch={Boolean(tailscale)} />
              ) : (
                <Pairing address={address} known={known} />
              )}
            </DialogContent>
          </Dialog>
        </>
      ) : null}
      {access && !isDesktop ? (
        <p className="text-sm text-muted-foreground">
          {access.address === null
            ? "To connect a phone, open Settings in the desktop app."
            : `Phones open Clanki at ${access.address}. Change this in the desktop app.`}
        </p>
      ) : null}
    </section>
  );
}

function AddressForm({ address }: { address: string | null }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState(address ?? "");
  const save = useMutation({
    mutationFn: () => savePhoneAddress(text.trim() || null),
    onSuccess: (access) => queryClient.setQueryData(phoneAccessQueryOptions.queryKey, access),
  });

  return (
    <form
      className="space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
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

/** What to do before there is an address. */
function Preparation({ port, hasSwitch }: { port: number; hasSwitch: boolean }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>Connect a phone</DialogTitle>
        <DialogDescription>
          Your phone reaches this computer through Tailscale, a private network between your own
          devices. You set it up once.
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

function Pairing({ address, known }: { address: string; known: Set<string> | null }) {
  const [attempt, setAttempt] = useState(1);
  const { data: devices } = useQuery({ ...devicesQueryOptions, refetchInterval: 2_000 });
  const added = devices?.find(({ id, kind }) => kind !== "desktop" && known?.has(id) === false);

  if (added) {
    return (
      <DialogHeader>
        <DialogTitle>{added.device ?? "The device"} is connected</DialogTitle>
        <DialogDescription>
          {added.kind === "app"
            ? null
            : "To open Clanki like an app, choose “Add to Home Screen” in the browser of the phone. "}
          If it is not yours, close this and remove it from the list.
        </DialogDescription>
      </DialogHeader>
    );
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>Connect a phone</DialogTitle>
        <DialogDescription>
          Scan this code with the Clanki app or the camera of your phone, with Tailscale connected.
          It opens {address}, works once, and gives access to all your data.
        </DialogDescription>
      </DialogHeader>
      <PairingCode key={attempt} onRenew={() => setAttempt(attempt + 1)} />
    </>
  );
}

/**
 * Whether it worked. The desktop app refuses its page the clipboard API, because the page shows mail
 * of strangers. This old way only works while the user clicks, so it needs no permission.
 */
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

/** The link exists for as long as this is on screen, and no longer than 2 minutes. */
function PairingCode({ onRenew }: { onRenew: () => void }) {
  const [link, setLink] = useState<PairingLink | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [hasExpired, setHasExpired] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- holds a link on the server while its code is on screen
  useEffect(() => {
    let hasLeft = false;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const created = createPairingLink();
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
    const remove = () => void created.then(({ id }) => deletePairingLink(id)).catch(() => {});
    // React does not clean up when the window reloads or closes. Electron ends the page before a
    // request from `pagehide` leaves when it closes the window, so that needs `beforeunload`.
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
          <QrCode text={link.href} label="Code that connects a phone" />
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
