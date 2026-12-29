import { CalendarDays, type LucideIcon, Mail, RefreshCw, Unplug } from "lucide-react";
import { useState } from "react";

import { entitiesQuery } from "@clanki/client/data/entities";
import { disconnectIntegration, syncIntegration } from "@clanki/client/data/integrations";
import { useMutation, useQuery } from "@clanki/client/react";
import type { SyncedServiceInfo } from "@clanki/client/synced-services";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { EntityButton } from "#/components/entities/EntityButton.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { AppPasswordForm } from "#/components/settings/AppPasswordForm.tsx";
import { IcloudCalendars } from "#/components/settings/IcloudCalendars.tsx";
import { IconTile, IntegrationItem } from "#/components/settings/IntegrationItem.tsx";
import { formatEntityDate } from "#/lib/entities/display.ts";
import type { IntegrationRecord, IntegrationType } from "@clanki/contracts/integrations/types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const ICONS: Record<IntegrationType, LucideIcon> = { gmail: Mail, icloud: CalendarDays };

type StatusBadge = { label: string; variant: "default" | "secondary" | "destructive" };

const STATUS_BADGES: Record<IntegrationRecord["status"], StatusBadge | null> = {
  connected: { label: "Connected", variant: "default" },
  syncing: { label: "Importing", variant: "secondary" },
  error: { label: "Needs attention", variant: "destructive" },
  disconnected: null,
};

export function SyncedServiceItem({
  service,
  integration,
  onOpen,
}: {
  service: SyncedServiceInfo;
  integration: IntegrationRecord | undefined;
  onOpen: () => void;
}) {
  const { type, name, summary } = service;
  const Icon = ICONS[type];
  // The group says already that it is connected.
  const badge =
    integration && integration.status !== "connected" ? STATUS_BADGES[integration.status] : null;
  return (
    <IntegrationItem
      icon={
        <IconTile>
          <Icon className="size-5" aria-hidden />
        </IconTile>
      }
      name={name}
      status={badge ? <Badge variant={badge.variant}>{badge.label}</Badge> : null}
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
  const Icon = ICONS[type];
  const badge = integration ? STATUS_BADGES[integration.status] : null;
  return (
    <Card className="shrink-0" role="group" aria-label={name}>
      <CardHeader>
        <div className="flex items-start gap-3">
          <IconTile>
            <Icon className="size-5" aria-hidden />
          </IconTile>
          <div className="min-w-0 flex-1 space-y-1">
            <CardTitle className="flex flex-wrap items-center gap-2">
              {name}
              {badge ? <Badge variant={badge.variant}>{badge.label}</Badge> : null}
            </CardTitle>
            <CardDescription>{service.description}</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {integration && integration.status !== "disconnected" ? (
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
  const { id, address, status, lastSyncAt, lastSyncError, failedMessages } = integration;
  const [isReplacingKey, setIsReplacingKey] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const sync = useMutation(syncIntegration);
  const disconnect = useMutation(disconnectIntegration);
  const { data: entities, error: entitiesError } = useQuery(entitiesQuery());
  const table = entities?.find(({ managedBy }) => managedBy === integration.type);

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
      {lastSyncError && status !== "error" ? (
        <Alert>
          <AlertDescription>{lastSyncError}</AlertDescription>
        </Alert>
      ) : (
        <ErrorAlert
          title={`Could not check for new ${content}`}
          error={lastSyncError ?? sync.error}
        />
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
        {table ? <EntityButton name={table.name} size="sm" /> : null}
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

      {integration.type === "icloud" ? <IcloudCalendars integrationId={id} /> : null}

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
