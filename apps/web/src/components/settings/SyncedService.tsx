import { RefreshCw, Unplug } from "lucide-react";
import { useState } from "react";

import { getSyncedStatus, getSyncProblem, type ServiceItem } from "@clanki/client/connections";
import { entitiesQuery } from "@clanki/client/data/entities";
import { disconnectIntegration, syncIntegration } from "@clanki/client/data/integrations";
import { useMutation, useQuery } from "@clanki/client/react";
import type { SyncedServiceInfo } from "@clanki/client/synced-services";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { EntityButton } from "#/components/entities/EntityButton.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { AppPasswordForm } from "#/components/settings/AppPasswordForm.tsx";
import { IcloudParts } from "#/components/settings/IcloudParts.tsx";
import { IntegrationItem, StatusBadge } from "#/components/settings/IntegrationItem.tsx";
import { ServiceIcon } from "#/components/settings/ServiceIcon.tsx";
import { formatEntityDate } from "#/lib/entities/display.ts";
import type { IntegrationRecord } from "@clanki/contracts/integrations/types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function SyncedServiceItem({
  service,
  status,
  onOpen,
}: Pick<Extract<ServiceItem, { type: "synced" }>, "service" | "status"> & { onOpen: () => void }) {
  const { type, name, summary } = service;
  return (
    <IntegrationItem
      icon={<ServiceIcon id={type} name={name} />}
      name={name}
      status={status ? <StatusBadge status={status} /> : null}
      description={summary}
      onOpen={onOpen}
    />
  );
}

export function SyncedServiceDetails({
  service,
  integration,
}: {
  service: SyncedServiceInfo;
  integration: IntegrationRecord | undefined;
}) {
  const { type, name } = service;
  const status = getSyncedStatus(integration);
  return (
    <Card className="shrink-0" role="group" aria-label={name}>
      <CardHeader>
        <div className="flex items-start gap-3">
          <ServiceIcon id={type} name={name} />
          <div className="min-w-0 flex-1 space-y-1">
            <CardTitle className="flex flex-wrap items-center gap-2">
              {name}
              {status ? <StatusBadge status={status} /> : null}
            </CardTitle>
            <CardDescription>{service.description}</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {integration && status ? (
          <ConnectedService service={service} integration={integration} />
        ) : (
          <AppPasswordForm service={service} knownAddress={null} />
        )}
      </CardContent>
    </Card>
  );
}

function ConnectedService({
  service,
  integration,
}: {
  service: SyncedServiceInfo;
  integration: IntegrationRecord;
}) {
  const { name, vendor, password, content } = service;
  const { id, address, status, lastSyncAt, failedMessages } = integration;
  const [isReplacingKey, setIsReplacingKey] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const sync = useMutation(syncIntegration);
  const disconnect = useMutation(disconnectIntegration);
  const { data: entities, error: entitiesError } = useQuery(entitiesQuery());
  const problem = getSyncProblem(integration, sync.error);
  const tables = entities?.filter(
    ({ managedBy }) => managedBy !== null && service.tables.includes(managedBy),
  );

  if (isReplacingKey) {
    return (
      <AppPasswordForm
        service={service}
        knownAddress={address}
        onDone={() => setIsReplacingKey(false)}
      />
    );
  }
  return (
    <>
      <dl className="m-0 grid gap-2 sm:grid-cols-2">
        <MetaItem label={service.accountLabel}>{address}</MetaItem>
        <MetaItem label="Last checked">
          {lastSyncAt ? formatEntityDate(lastSyncAt) : `Importing your ${content}…`}
        </MetaItem>
      </dl>

      <ErrorAlert title={`Could not disconnect ${name}`} error={disconnect.error} />
      <ErrorAlert title={`Could not find the table with your ${content}`} error={entitiesError} />
      {problem?.type === "note" ? (
        <Alert>
          <AlertDescription>{problem.text}</AlertDescription>
        </Alert>
      ) : (
        <ErrorAlert title={`Could not check for new ${content}`} error={problem?.error} />
      )}

      {failedMessages > 0 ? (
        <p className="m-0 text-sm text-muted-foreground">
          {failedMessages === 1
            ? "1 message could not be read."
            : `${failedMessages} messages could not be read.`}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2 pointer-coarse:items-center">
        {status === "error" ? (
          <Button size="sm" onClick={() => setIsReplacingKey(true)}>
            Enter a new {password.name}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="outline"
          disabled={sync.isPending || status === "syncing"}
          onClick={() => sync.run(id)}
        >
          <RefreshCw className={sync.isPending ? "animate-spin" : ""} aria-hidden />
          {status === "error" ? "Try again" : `Check for new ${content}`}
        </Button>
        {tables?.map((table) => (
          <EntityButton key={table.name} name={table.name} size="sm" />
        ))}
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

      {integration.type === "icloud" ? <IcloudParts integrationId={id} /> : null}

      <ConfirmDialog
        open={isConfirming}
        onOpenChange={setIsConfirming}
        title={`Disconnect ${name}?`}
        action="Disconnect"
        isDestructive
        onConfirm={() => disconnect.run(id)}
      >
        {service.afterDisconnect} The {password.name} keeps working until you{" "}
        <a href={password.url} target="_blank" rel="noopener noreferrer">
          delete it at {vendor}
        </a>
        .
      </ConfirmDialog>
    </>
  );
}

function MetaItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="m-0 text-xs uppercase tracking-[0.14em] text-muted-foreground">{label}</dt>
      <dd className="m-0 mt-1 truncate">{children}</dd>
    </div>
  );
}
