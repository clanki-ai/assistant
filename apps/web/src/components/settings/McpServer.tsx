import { KeyRound, Unplug } from "lucide-react";
import { useId, useState } from "react";

import {
  getServerStatus,
  needsSignIn,
  type ServiceItem,
  TOOL_APPROVALS,
} from "@clanki/client/connections";
import {
  disconnectMcpServer,
  renameMcpServer,
  setMcpToolApproval,
} from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import { groupTools, type ToolGroup } from "@clanki/client/tool-groups";
import { getToolLabels } from "@clanki/client/tool-labels";
import type { McpServerRecord, McpToolApproval } from "@clanki/contracts/integrations/mcp";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { IntegrationItem, StatusBadge } from "#/components/settings/IntegrationItem.tsx";
import { McpAccess } from "#/components/settings/McpAccess.tsx";
import { McpSignInSteps } from "#/components/settings/McpSignInSteps.tsx";
import { ServiceIcon } from "#/components/settings/ServiceIcon.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { useMcpSignInAgain } from "#/lib/mcp-sign-in.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

function CustomBadge({ catalogId }: Pick<McpServerRecord, "catalogId">) {
  return catalogId === null ? <Badge variant="outline">Custom</Badge> : null;
}

export function McpServerItem({
  server,
  status,
  onOpen,
}: Pick<Extract<ServiceItem, { type: "server" }>, "server" | "status"> & { onOpen: () => void }) {
  const { name, host, catalogId } = server;
  return (
    <IntegrationItem
      icon={<ServiceIcon id={catalogId} name={name} />}
      name={name}
      badge={<CustomBadge catalogId={catalogId} />}
      status={status ? <StatusBadge status={status} /> : null}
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
  const { id, name, host, catalogId, lastError } = server;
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
            <StatusBadge status={getServerStatus(server)} />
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
                variant={needsSignIn(server) ? "default" : "outline"}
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
          {!canSignIn && needsSignIn(server) ? (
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

function ToolList({ server }: { server: McpServerRecord }) {
  const groups = groupTools(server);
  return groups.length === 0 ? (
    <p className="m-0 text-sm text-muted-foreground">
      It offers nothing that the assistant can use.
    </p>
  ) : (
    groups.map((group) => <ToolGroupList key={group.title} server={server} group={group} />)
  );
}

function ToolGroupList({
  server: { id, tools: allTools },
  group: { title, description, tools, change: groupChange },
}: {
  server: McpServerRecord;
  group: ToolGroup;
}) {
  const change = useMutation(setMcpToolApproval);
  const [wanted, setWanted] = useState<McpToolApproval | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const labels = getToolLabels(allTools.map(({ name }) => name));
  const isForGroup = wanted !== null && wanted.names.length > 1;
  const choose = (body: McpToolApproval) => {
    setWanted(body);
    change.run({ id, ...body });
  };

  return (
    <>
      <SettingsGroup
        role="list"
        title={title}
        description={description}
        action={
          groupChange ? (
            <Button
              size="sm"
              variant="outline"
              disabled={change.isPending}
              onClick={() =>
                groupChange.warning ? setIsConfirming(true) : choose(groupChange.body)
              }
            >
              {groupChange.label}
            </Button>
          ) : null
        }
        problem={
          <ErrorAlert title="Could not change these" error={isForGroup ? change.error : null} />
        }
      >
        {tools.map(({ name, description: text, approval, changedSinceAllowed }) => {
          const isWanted = wanted?.names.includes(name) === true;
          const label = labels.get(name) ?? name;
          const current = change.isPending && isWanted ? wanted.approval : approval;
          return (
            <Item key={name} role="listitem">
              <ItemContent className="min-w-0 basis-60">
                <ItemTitle className="break-words" title={name}>
                  {label}
                </ItemTitle>
                {text ? <ItemDescription>{text}</ItemDescription> : null}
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
                  {TOOL_APPROVALS.map(({ value, label: choice }) => (
                    <ToggleGroupItem
                      key={value}
                      value={value}
                      onClick={() => {
                        if (value !== current || changedSinceAllowed) {
                          choose({ names: [name], approval: value });
                        }
                      }}
                    >
                      {choice}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </ItemActions>
              <ErrorAlert
                title="Could not change this"
                error={isWanted && !isForGroup ? change.error : null}
              />
            </Item>
          );
        })}
      </SettingsGroup>
      {groupChange?.warning ? (
        <ConfirmDialog
          open={isConfirming}
          onOpenChange={setIsConfirming}
          title={groupChange.warning.title}
          action="Always allow all"
          onConfirm={() => choose(groupChange.body)}
        >
          {groupChange.warning.text}
        </ConfirmDialog>
      ) : null}
    </>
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
