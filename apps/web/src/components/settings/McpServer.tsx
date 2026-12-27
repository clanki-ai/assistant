import { KeyRound, Unplug } from "lucide-react";
import { useId, useState } from "react";

import {
  disconnectMcpServer,
  renameMcpServer,
  signInToMcpServer,
} from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { IntegrationCard, LetterTile } from "#/components/settings/IntegrationCard.tsx";
import { McpSignInSteps } from "#/components/settings/McpSignInSteps.tsx";
import { useMcpSignIn } from "#/lib/mcp-sign-in.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item";

const STATUS_BADGES = {
  connected: { label: "Connected", variant: "default" },
  expired: { label: "Sign in again", variant: "destructive" },
  error: { label: "Needs attention", variant: "destructive" },
} as const;

function StatusBadge({ status }: Pick<McpServerRecord, "status">) {
  const { label, variant } = STATUS_BADGES[status];
  return <Badge variant={variant}>{label}</Badge>;
}

function CustomBadge({ catalogId }: Pick<McpServerRecord, "catalogId">) {
  return catalogId === null ? <Badge variant="outline">Custom</Badge> : null;
}

export function McpServerCard({ server, onOpen }: { server: McpServerRecord; onOpen: () => void }) {
  const { name, host, catalogId, status } = server;
  return (
    <IntegrationCard
      icon={<LetterTile name={name} />}
      name={name}
      badge={<CustomBadge catalogId={catalogId} />}
      // The group says already that it is connected.
      status={status === "connected" ? null : <StatusBadge status={status} />}
      description={host}
      onOpen={onOpen}
    />
  );
}

export function McpServerDetails({
  server,
  canSignIn,
  onDisconnected,
}: {
  server: McpServerRecord;
  canSignIn: boolean;
  onDisconnected: () => void;
}) {
  const { id, name, host, catalogId, status, lastError, tools } = server;
  const [isConfirming, setIsConfirming] = useState(false);
  const start = useMutation(signInToMcpServer);
  const disconnect = useMutation(disconnectMcpServer);
  const signIn = useMcpSignIn();

  return (
    <div className="flex flex-col gap-5" role="group" aria-label={name}>
      <div className="flex items-center gap-3">
        <LetterTile name={name} />
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 font-heading font-medium">
            <span className="truncate" title={name}>
              {name}
            </span>
            <CustomBadge catalogId={catalogId} />
            <StatusBadge status={status} />
          </h3>
          <p className="m-0 truncate text-sm text-muted-foreground">{host}</p>
        </div>
      </div>

      {signIn.url === null ? (
        <>
          <ErrorAlert title="Clanki cannot use this server now" error={lastError} />
          <ErrorAlert title="Could not sign in" error={start.error ?? signIn.error} />
          <ErrorAlert title={`Could not disconnect ${name}`} error={disconnect.error} />
          <div className="flex flex-wrap items-center gap-2">
            {canSignIn ? (
              <Button
                size="sm"
                variant={status === "expired" ? "default" : "outline"}
                disabled={start.isPending}
                onClick={() => {
                  signIn.reset();
                  start.run(id, { onSuccess: (step) => signIn.follow(step) });
                }}
              >
                <KeyRound aria-hidden />
                {start.isPending ? "Asking the server…" : "Sign in again"}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              disabled={disconnect.isPending}
              onClick={() => setIsConfirming(true)}
            >
              <Unplug aria-hidden />
              Disconnect
            </Button>
          </div>
          {!canSignIn && status === "expired" ? (
            <p className="m-0 text-sm text-muted-foreground">
              To sign in again, open the Clanki app on the computer that it runs on.
            </p>
          ) : null}
        </>
      ) : (
        <McpSignInSteps url={signIn.url} onCancel={signIn.cancel} />
      )}
      <ErrorAlert title="Could not cancel the sign-in" error={signIn.cancelError} />

      <RenameForm key={name} server={server} />

      <section className="space-y-3" aria-label="Tools">
        <div>
          <h4 className="text-sm font-medium">Tools</h4>
          <p className="m-0 text-sm text-muted-foreground">
            {tools.length === 0
              ? "This server offers no tools."
              : "The assistant cannot use these yet."}
          </p>
        </div>
        <ItemGroup className="gap-2">
          {tools.map((tool) => (
            <Item key={tool.name} role="listitem">
              <ItemContent className="min-w-0">
                <ItemTitle className="break-all">{tool.name}</ItemTitle>
                {tool.description ? <ItemDescription>{tool.description}</ItemDescription> : null}
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
      </section>

      <ConfirmDialog
        open={isConfirming}
        onOpenChange={setIsConfirming}
        title={`Disconnect ${name}?`}
        action="Disconnect"
        onConfirm={() => disconnect.run(id, { onSuccess: onDisconnected })}
      >
        To use it again, you have to sign in again.
      </ConfirmDialog>
    </div>
  );
}

function RenameForm({ server: { id, name } }: { server: McpServerRecord }) {
  const inputId = useId();
  const [value, setValue] = useState(name);
  const rename = useMutation(renameMcpServer);
  return (
    <form
      className="flex flex-col gap-2 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        rename.run({ id, name: value });
      }}
    >
      <label htmlFor={inputId} className="font-medium">
        Name
      </label>
      <div className="flex gap-2">
        <Input
          id={inputId}
          required
          maxLength={100}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          autoComplete="off"
        />
        <Button
          type="submit"
          variant="outline"
          disabled={rename.isPending || !value.trim() || value.trim() === name}
        >
          Save
        </Button>
      </div>
      <ErrorAlert title="Could not change the name" error={rename.error} />
    </form>
  );
}
