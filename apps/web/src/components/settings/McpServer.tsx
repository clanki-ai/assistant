import { KeyRound, Unplug } from "lucide-react";
import { useId, useState } from "react";

import {
  disconnectMcpServer,
  renameMcpServer,
  setMcpToolApproval,
} from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import { getToolLabels } from "@clanki/client/tool-labels";
import type { McpServerRecord, McpToolApproval } from "@clanki/contracts/integrations/mcp";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { IntegrationItem } from "#/components/settings/IntegrationItem.tsx";
import { McpAccess } from "#/components/settings/McpAccess.tsx";
import { McpSignInSteps } from "#/components/settings/McpSignInSteps.tsx";
import { ServiceIcon } from "#/components/settings/ServiceIcon.tsx";
import { useMcpSignInAgain } from "#/lib/mcp-sign-in.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const STATUS_BADGES = {
  connected: { label: "Connected", variant: "default" },
  expired: { label: "Sign in again", variant: "destructive" },
  error: { label: "Needs attention", variant: "destructive" },
} as const;

export function StatusBadge({ status }: Pick<McpServerRecord, "status">) {
  const { label, variant } = STATUS_BADGES[status];
  return <Badge variant={variant}>{label}</Badge>;
}

function CustomBadge({ catalogId }: Pick<McpServerRecord, "catalogId">) {
  return catalogId === null ? <Badge variant="outline">Custom</Badge> : null;
}

/** Shows nothing for "connected", which the group of the card says already. */
function ProblemBadge({ server: { status, tools } }: { server: McpServerRecord }) {
  if (status !== "connected") {
    return <StatusBadge status={status} />;
  }
  return tools.some(({ changedSinceAllowed }) => changedSinceAllowed) ? (
    <Badge variant="destructive">Review changes</Badge>
  ) : null;
}

export function McpServerItem({ server, onOpen }: { server: McpServerRecord; onOpen: () => void }) {
  const { name, host, catalogId } = server;
  return (
    <IntegrationItem
      icon={<ServiceIcon id={catalogId} name={name} />}
      name={name}
      badge={<CustomBadge catalogId={catalogId} />}
      status={<ProblemBadge server={server} />}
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
  const { id, name, host, catalogId, status, lastError } = server;
  const [isConfirming, setIsConfirming] = useState(false);
  const disconnect = useMutation(disconnectMcpServer);
  const signIn = useMcpSignInAgain(id);

  return (
    <div className="flex flex-col gap-5" role="group" aria-label={name}>
      <div className="flex items-center gap-3">
        <ServiceIcon id={catalogId} name={name} />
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

      {signIn.page === null ? (
        <>
          <ErrorAlert title={`Clanki cannot use ${name} now`} error={lastError} />
          <ErrorAlert title="Could not sign in" error={signIn.error} />
          <ErrorAlert title={`Could not disconnect ${name}`} error={disconnect.error} />
          <div className="flex flex-wrap items-center gap-2">
            {canSignIn ? (
              <Button
                size="sm"
                variant={status === "expired" ? "default" : "outline"}
                disabled={signIn.isStarting}
                onClick={signIn.start}
              >
                <KeyRound aria-hidden />
                {signIn.isStarting ? "Starting…" : "Sign in again"}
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
              To sign in again, open the Clanki app on your computer or phone.
            </p>
          ) : null}
        </>
      ) : (
        <McpSignInSteps page={signIn.page} onCancel={signIn.cancel} />
      )}
      <ErrorAlert title="Could not cancel the sign-in" error={signIn.cancelError} />

      <McpAccess server={server} />

      <RenameForm key={name} server={server} />

      <ToolList server={server} />

      <ConfirmDialog
        open={isConfirming}
        onOpenChange={setIsConfirming}
        title={`Disconnect ${name}?`}
        action="Disconnect"
        isDestructive
        onConfirm={() => disconnect.run(id, { onSuccess: onDisconnected })}
      >
        To use it again, you have to sign in again.
      </ConfirmDialog>
    </div>
  );
}

const APPROVALS = [
  { value: "ask", label: "Ask" },
  { value: "allow", label: "Always allow" },
] as const;

function ToolList({ server: { id, tools } }: { server: McpServerRecord }) {
  const change = useMutation(setMcpToolApproval);
  const [wanted, setWanted] = useState<McpToolApproval | null>(null);
  const labels = getToolLabels(tools.map(({ name }) => name));

  return (
    <section className="space-y-3" aria-label="What it can do">
      <div>
        <h4 className="text-sm font-medium">What it can do</h4>
        <p className="m-0 text-sm text-muted-foreground">
          {tools.length === 0
            ? "It offers nothing that the assistant can use."
            : "Choose what the assistant can do without asking you first."}
        </p>
      </div>
      {tools.length === 0 ? null : (
        <ItemGroup role="list">
          {tools.map(({ name, description, approval, changedSinceAllowed }) => {
            const isWanted = wanted?.name === name;
            const label = labels.get(name) ?? name;
            const current = change.isPending && isWanted ? wanted.approval : approval;
            return (
              <Item key={name} role="listitem">
                <ItemContent className="min-w-0 basis-60">
                  <ItemTitle className="break-words" title={name}>
                    {label}
                  </ItemTitle>
                  {description ? <ItemDescription>{description}</ItemDescription> : null}
                  {changedSinceAllowed ? (
                    <p className="m-0 text-sm text-destructive">
                      This changed since you allowed it. Choose again.
                    </p>
                  ) : null}
                </ItemContent>
                <ItemActions>
                  <ToggleGroup
                    value={[current]}
                    disabled={change.isPending}
                    aria-label={`Approval for ${label}`}
                  >
                    {APPROVALS.map(({ value, label: choice }) => (
                      <ToggleGroupItem
                        key={value}
                        value={value}
                        onClick={() => {
                          if (value !== current || changedSinceAllowed) {
                            setWanted({ name, approval: value });
                            change.run({ id, name, approval: value });
                          }
                        }}
                      >
                        {choice}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </ItemActions>
                <ErrorAlert title="Could not change this" error={isWanted ? change.error : null} />
              </Item>
            );
          })}
        </ItemGroup>
      )}
    </section>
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
