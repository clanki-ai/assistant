import { ClipboardPaste, ExternalLink } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from "react";

import { connectGmail } from "@clanki/client/data/integrations";
import { useMutation } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { gmail } from "@clanki/contracts/integrations/mail/provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const TWO_STEP_URL = "https://myaccount.google.com/signinoptions/two-step-verification";

/** Asks for the address, unless that is known, and for an app password. */
export function GmailConnectForm({
  knownAddress,
  onDone,
}: {
  knownAddress: string | null;
  onDone?: () => void;
}) {
  const id = useId();
  const keyInput = useRef<HTMLInputElement>(null);
  const [address, setAddress] = useState(knownAddress ?? "");
  const [key, setKey] = useState("");
  const [canPaste, setCanPaste] = useState(true);
  const connect = useMutation(connectGmail);
  const stopWaiting = useEffectEvent(() => connect.cancel());

  // Google can take half a minute to answer, and then nobody waits for it any more.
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
          <label htmlFor={`${id}-address`}>Your Gmail address</label>
          <Input
            id={`${id}-address`}
            type="email"
            required
            value={address}
            readOnly={knownAddress !== null}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="ada@gmail.com"
            autoComplete="email"
          />
        </Step>
        <Step number={2}>
          <p className="m-0">Make an app password at Google</p>
          <p className="m-0 text-muted-foreground">
            That is a separate password of 16 letters, for one program. Google may ask you to sign
            in. Type a name, such as Clanki, choose Create, and copy the letters.
          </p>
          <a
            href={gmail.keyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(buttonVariants({ size: "sm", variant: "outline" }), "self-start")}
          >
            <ExternalLink aria-hidden />
            Open Google’s page
          </a>
          <p className="m-0 text-muted-foreground">
            If Google says that the setting is not available,{" "}
            <a className="underline" href={TWO_STEP_URL} target="_blank" rel="noopener noreferrer">
              turn on 2-Step Verification
            </a>{" "}
            first. For a work or school account, the administrator decides whether it is allowed.
          </p>
        </Step>
        <Step number={3}>
          <label htmlFor={`${id}-key`}>Paste the app password</label>
          <div className="flex gap-2 max-sm:flex-col max-sm:items-start">
            <Input
              ref={keyInput}
              id={`${id}-key`}
              type="password"
              required
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder="16 letters, with or without spaces"
              autoComplete="off"
              spellCheck={false}
            />
            <Button type="button" variant="outline" onClick={() => void paste()}>
              <ClipboardPaste aria-hidden />
              Paste
            </Button>
          </div>
          {!canPaste && !key ? (
            <p className="m-0 text-muted-foreground" role="status">
              Clanki may not read the clipboard here. Press ⌘V or Ctrl+V in the field instead.
            </p>
          ) : null}
          <ErrorAlert title="Could not connect Gmail" error={connect.error} />
        </Step>
      </ol>

      <Alert>
        <AlertDescription>
          An app password gives full access: whoever has it can read, send and delete your mail.
          Clanki only reads. It keeps the password encrypted on the computer it runs on, and never
          shows it again. To take it back, delete it on the same page of Google.
        </AlertDescription>
      </Alert>

      <div className="flex gap-2">
        <Button type="submit" disabled={connect.isPending || !address.trim() || !key.trim()}>
          {connect.isPending ? "Checking with Google…" : "Connect Gmail"}
        </Button>
        {onDone ? (
          <Button type="button" variant="ghost" onClick={onDone}>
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
