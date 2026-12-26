import { useMutation, useQuery } from "@tanstack/react-query";
import { Mail, RefreshCw, Unplug } from "lucide-react";
import { useState } from "react";

import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { EntityButton } from "#/components/entities/EntityButton.tsx";
import { GmailConnectForm } from "#/components/settings/GmailConnectForm.tsx";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { integrationsQueryOptions, refreshIntegrations } from "#/lib/integrations/api.ts";
import { disconnectIntegration, syncIntegrationNow } from "#/lib/integrations/client.ts";
import { gmail } from "@clanki/contracts/integrations/mail/provider";
import type { IntegrationRecord } from "@clanki/contracts/integrations/types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** The server syncs by itself, so the page has to ask how it goes. */
const REFRESH_MS = 3_000;

const STATUS_BADGES = {
  connected: { label: "Connected", variant: "default" },
  syncing: { label: "Importing", variant: "secondary" },
  error: { label: "Needs attention", variant: "destructive" },
} as const;

export function IntegrationsSection() {
  const {
    data: integrations,
    error,
    refetch,
  } = useQuery({
    ...integrationsQueryOptions,
    // Without data, the next try would replace the error with the loading message.
    refetchInterval: ({ state }) => (state.data ? REFRESH_MS : false),
  });

  if (!integrations) {
    return error ? (
      <ErrorAlert
        title="Could not load the integrations"
        error={error}
        action={
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
            Try again
          </Button>
        }
      />
    ) : (
      <CollectionStatusCard message="Loading integrations…" />
    );
  }

  const integration = integrations.at(0);
  const isConnected = integration !== undefined && integration.status !== "disconnected";
  const badge =
    isConnected && integration.status !== "disconnected" ? STATUS_BADGES[integration.status] : null;

  return (
    <Card className="shrink-0" role="group" aria-label="Gmail">
      <CardHeader>
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
            <Mail className="size-5" aria-hidden />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <CardTitle className="flex flex-wrap items-center gap-2">
              Gmail
              {badge ? <Badge variant={badge.variant}>{badge.label}</Badge> : null}
            </CardTitle>
            <CardDescription>
              Imports your newest mail, and new mail within seconds. No attachments.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {isConnected ? (
          <ConnectedGmail integration={integration} />
        ) : (
          <GmailConnectForm knownAddress={null} />
        )}
      </CardContent>
    </Card>
  );
}

function ConnectedGmail({ integration }: { integration: IntegrationRecord }) {
  const { id, address, status, lastSyncAt, lastSyncError, failedMessages } = integration;
  const [isReplacingKey, setIsReplacingKey] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const sync = useMutation({
    mutationFn: () => syncIntegrationNow(id),
    onSettled: refreshIntegrations,
  });
  const disconnect = useMutation({
    mutationFn: () => disconnectIntegration(id),
    onSuccess: refreshIntegrations,
  });

  if (isReplacingKey) {
    return <GmailConnectForm knownAddress={address} onDone={() => setIsReplacingKey(false)} />;
  }
  return (
    <>
      <dl className="m-0 grid gap-2 sm:grid-cols-2">
        <MetaItem label="Mailbox">{address}</MetaItem>
        <MetaItem label="Last sync">
          {lastSyncAt ? formatEntityDate(lastSyncAt) : "Importing your newest mail…"}
        </MetaItem>
      </dl>

      <ErrorAlert title="Could not disconnect Gmail" error={disconnect.error} />
      {lastSyncError && status !== "error" ? (
        <Alert>
          <AlertDescription>{lastSyncError}</AlertDescription>
        </Alert>
      ) : (
        <ErrorAlert title="Could not sync Gmail" error={lastSyncError ?? sync.error} />
      )}

      {failedMessages > 0 ? (
        <p className="m-0 text-sm text-muted-foreground">
          {failedMessages === 1
            ? "1 message could not be read."
            : `${failedMessages} messages could not be read.`}{" "}
          Clanki tries again once a day and when you sync now, unless a message has too many parts.
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2 pointer-coarse:items-center">
        {status === "error" ? (
          <Button type="button" size="sm" onClick={() => setIsReplacingKey(true)}>
            Enter a new app password
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={sync.isPending || status === "syncing"}
          onClick={() => sync.mutate()}
        >
          <RefreshCw className={sync.isPending ? "animate-spin" : ""} aria-hidden />
          {status === "error" ? "Try again" : "Sync now"}
        </Button>
        <EntityButton name="email" size="sm" />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disconnect.isPending}
          onClick={() => setIsConfirming(true)}
        >
          <Unplug aria-hidden />
          Disconnect
        </Button>
      </div>

      <AlertDialog open={isConfirming} onOpenChange={setIsConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect Gmail?</AlertDialogTitle>
            <AlertDialogDescription>
              Clanki deletes its app password and stops reading new mail. The mail that it imported
              stays. The app password itself works until you{" "}
              <a href={gmail.keyUrl} target="_blank" rel="noopener noreferrer">
                delete it at Google
              </a>
              .
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setIsConfirming(false);
                disconnect.mutate();
              }}
            >
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
