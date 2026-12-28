import { ClipboardPaste, ExternalLink } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from "react";

import { useMutation } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import type { SyncedServiceInfo } from "#/components/settings/synced-services.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function AppPasswordForm({
  service,
  knownAddress,
  onDone,
}: {
  service: SyncedServiceInfo;
  knownAddress: string | null;
  onDone?: () => void;
}) {
  const { name, vendor, password } = service;
  const id = useId();
  const keyInput = useRef<HTMLInputElement>(null);
  const [address, setAddress] = useState(knownAddress ?? "");
  const [key, setKey] = useState("");
  const [canPaste, setCanPaste] = useState(true);
  const connect = useMutation(service.connect);
  const stopWaiting = useEffectEvent(() => connect.cancel());

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- ends the request with the form
  useEffect(() => () => stopWaiting(), []);

  const paste = async () => {
    try {
      setKey(await navigator.clipboard.readText());
      setCanPaste(true);
    } catch {
      // The desktop app and some browsers do not let a page read the clipboard.
      setCanPaste(false);
      keyInput.current?.focus();
    }
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        connect.run({ address, key }, { onSuccess: () => onDone?.() });
      }}
    >
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        <Step number={1}>
          <label htmlFor={`${id}-address`}>{service.addressLabel}</label>
          <Input
            id={`${id}-address`}
            type="email"
            required
            value={address}
            readOnly={knownAddress !== null}
            onChange={(event) => setAddress(event.target.value)}
            placeholder={service.addressExample}
            autoComplete="email"
          />
        </Step>
        <Step number={2}>
          <p className="m-0">
            Make an {password.name} at {vendor}
          </p>
          <p className="m-0 text-muted-foreground">{password.steps}</p>
          <a
            href={password.url}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(buttonVariants({ size: "sm", variant: "outline" }), "self-start")}
          >
            <ExternalLink aria-hidden />
            Open {vendor}’s page
          </a>
          <p className="m-0 text-muted-foreground">
            {password.help.problem}{" "}
            <a
              className="underline"
              href={password.help.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {password.help.action}
            </a>{" "}
            first. {password.help.note}
          </p>
        </Step>
        <Step number={3}>
          <label htmlFor={`${id}-key`}>Paste the {password.name}</label>
          <div className="flex gap-2 max-sm:flex-col max-sm:items-start">
            <Input
              ref={keyInput}
              id={`${id}-key`}
              type="password"
              required
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder={password.example}
              autoComplete="off"
              spellCheck={false}
            />
            <Button variant="outline" onClick={() => void paste()}>
              <ClipboardPaste aria-hidden />
              Paste
            </Button>
          </div>
          {!canPaste && !key ? (
            <p className="m-0 text-muted-foreground" role="status">
              Clanki may not read the clipboard here. Press ⌘V or Ctrl+V in the field instead.
            </p>
          ) : null}
          <ErrorAlert title={`Could not connect ${name}`} error={connect.error} />
        </Step>
      </ol>

      <Alert>
        <AlertDescription>
          {password.access} Clanki only reads, and stores the password encrypted. To take it back,
          delete it on the same page of {vendor}.
        </AlertDescription>
      </Alert>

      <div className="flex gap-2">
        <Button type="submit" disabled={connect.isPending || !address.trim() || !key.trim()}>
          {connect.isPending ? `Checking with ${vendor}…` : `Connect ${name}`}
        </Button>
        {onDone ? (
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function Step({ number, children }: { number: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium"
      >
        {number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">{children}</div>
    </li>
  );
}
