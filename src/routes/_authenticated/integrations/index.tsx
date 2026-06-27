import { createFileRoute } from "@tanstack/react-router";
import { useLiveQuery } from "@tanstack/react-db";
import { useQuery } from "@tanstack/react-query";
import { Mail, PlugZap, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";

import {
  ClientCollectionRoute,
  allCollectionsReady,
} from "#/components/collection/CollectionPage.tsx";
import { CollectionSkeleton } from "#/components/collection/CollectionSkeleton.tsx";
import {
  collectionExploreRoute,
  kickoffCollectionPrefetch,
} from "#/components/collection/collection-route.ts";
import {
  fixtureGmailIntegration,
  fixtureIntegrationType,
} from "#/components/collection/fixtures.ts";
import { IntegrationsHeader, IntegrationsView } from "#/components/collection/views.tsx";
import ExploreShell from "#/components/ExploreShell.tsx";
import { OntologyEntityButton } from "#/components/ontology/OntologyEntityButton.tsx";
import { resolveOAuthCallbackUrl } from "#/lib/auth-config.ts";
import { authClient } from "#/lib/auth-client.ts";
import {
  integrationTypesCollection,
  integrationsCollection,
  prefetchGmailAuth,
  prefetchIntegrationTypes,
  prefetchIntegrations,
  refreshIntegrations,
} from "#/lib/db/integrations.ts";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { gmailAuthQueryOptions } from "#/lib/integrations/api.ts";
import {
  createIntegration,
  deleteIntegration,
  syncIntegrationNow,
} from "#/lib/integrations/client.ts";
import { GMAIL_READONLY_SCOPE } from "#/lib/integrations/gmail/scopes.ts";
import type { IntegrationRecord, IntegrationStatus } from "#/lib/integrations/types.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/integrations/")({
  ...collectionExploreRoute,
  loader: () => {
    kickoffCollectionPrefetch(prefetchIntegrations, prefetchIntegrationTypes, prefetchGmailAuth);
  },
  component: IntegrationsRoute,
});

type GmailSetupPhase = "authorize" | "create" | "connected";

function IntegrationsSkeleton({
  loading,
  children,
}: {
  loading: boolean;
  children?: React.ReactNode;
}) {
  return (
    <CollectionSkeleton
      name="integrations-index"
      loading={loading}
      fixture={
        <IntegrationsView
          integration={fixtureGmailIntegration}
          integrationType={fixtureIntegrationType}
        />
      }
    >
      {children}
    </CollectionSkeleton>
  );
}

function IntegrationsRoute() {
  return (
    <ClientCollectionRoute fallback={<IntegrationsSkeleton loading />}>
      <IntegrationsPage />
    </ClientCollectionRoute>
  );
}

function getGmailSetupPhase(
  hasGmailScope: boolean,
  hasIntegration: boolean,
  tokenHealthy: boolean,
): GmailSetupPhase {
  if (!hasGmailScope || !tokenHealthy) {
    return "authorize";
  }

  if (!hasIntegration) {
    return "create";
  }

  return "connected";
}

function IntegrationsPage() {
  const { data: integrations, isReady: integrationsReady } = useLiveQuery((q) =>
    q
      .from({ integration: integrationsCollection })
      .orderBy(({ integration }) => integration.id, "asc"),
  );
  const { data: types, isReady: typesReady } = useLiveQuery((q) =>
    q.from({ type: integrationTypesCollection }),
  );
  const { data: gmailAuth, isPending: gmailAuthPending } = useQuery(gmailAuthQueryOptions());

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const runAction = async (actionKey: string, action: () => Promise<void>) => {
    setBusyAction(actionKey);
    setError(null);
    setNotice(null);

    try {
      await action();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Something went wrong");
    } finally {
      setBusyAction(null);
    }
  };

  const handleConnectGmail = () => {
    void runAction("connect-gmail", async () => {
      await authClient.linkSocial({
        provider: "google",
        scopes: [GMAIL_READONLY_SCOPE],
        callbackURL: resolveOAuthCallbackUrl("/integrations"),
      });
    });
  };

  const handleCreateGmail = () => {
    void runAction("create-gmail", async () => {
      await createIntegration({
        type: "gmail",
        displayName: "Gmail",
      });
      await refreshIntegrations();
    });
  };

  const handleSync = (id: number) => {
    void runAction("sync", async () => {
      const run = await syncIntegrationNow(id);
      await refreshIntegrations();
      const { inserted, updated } = run.stats;
      setNotice(`Imported ${inserted + updated} emails (${inserted} new, ${updated} updated).`);
    });
  };

  const handleDelete = (id: number) => {
    void runAction("delete", async () => {
      await deleteIntegration(id);
      await refreshIntegrations();
    });
  };

  const loading =
    !allCollectionsReady(integrationsReady, typesReady) || gmailAuthPending || !gmailAuth;

  if (loading) {
    return <IntegrationsSkeleton loading />;
  }

  const gmailIntegration = integrations.at(0);
  const gmailType = types.at(0);
  const needsReconnect = gmailAuth.hasGmailScope && !gmailAuth.tokenHealthy;
  const phase = getGmailSetupPhase(
    gmailAuth.hasGmailScope,
    Boolean(gmailIntegration),
    gmailAuth.tokenHealthy,
  );

  return (
    <IntegrationsSkeleton loading={false}>
      <ExploreShell>
        <div className="space-y-6">
          <IntegrationsHeader />

          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {notice ? (
            <Alert>
              <AlertDescription>{notice}</AlertDescription>
            </Alert>
          ) : null}

          <Card>
            <CardHeader>
              <div className="flex items-start gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
                  <Mail className="size-5" aria-hidden />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>{gmailType?.displayName ?? "Gmail"}</CardTitle>
                    {phase === "connected" && gmailIntegration ? (
                      <StatusBadge status={gmailIntegration.status} />
                    ) : null}
                  </div>
                  <CardDescription>
                    {phase === "authorize"
                      ? needsReconnect
                        ? "Google access expired. Reconnect to resume Gmail sync."
                        : "Grant read-only Gmail access to your Google account."
                      : phase === "create"
                        ? "Gmail is authorized. Add the integration to register email and person entities."
                        : (gmailType?.description ??
                          "Import email messages and contacts into the ontology.")}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {phase === "authorize" ? (
                <>
                  {needsReconnect && gmailAuth.tokenError ? (
                    <Alert variant="destructive">
                      <AlertDescription>{gmailAuth.tokenError}</AlertDescription>
                    </Alert>
                  ) : null}
                  <Button type="button" onClick={handleConnectGmail} disabled={busyAction !== null}>
                    <PlugZap className="size-4" aria-hidden />
                    {busyAction === "connect-gmail"
                      ? "Redirecting…"
                      : needsReconnect
                        ? "Reconnect Google"
                        : gmailAuth.hasGoogleAccount
                          ? "Grant Gmail access"
                          : "Connect Google account"}
                  </Button>
                </>
              ) : null}

              {phase === "create" ? (
                <Button type="button" onClick={handleCreateGmail} disabled={busyAction !== null}>
                  {busyAction === "create-gmail" ? "Creating…" : "Add Gmail integration"}
                </Button>
              ) : null}

              {phase === "connected" && gmailIntegration ? (
                <ConnectedGmailIntegration
                  integration={gmailIntegration}
                  currentContractVersion={gmailType?.contractVersion}
                  busyAction={busyAction}
                  onSync={() => handleSync(gmailIntegration.id)}
                  onDelete={() => handleDelete(gmailIntegration.id)}
                />
              ) : null}

              {needsReconnect && gmailIntegration ? (
                <ConnectedGmailIntegration
                  integration={gmailIntegration}
                  currentContractVersion={gmailType?.contractVersion}
                  busyAction={busyAction}
                  onSync={() => handleSync(gmailIntegration.id)}
                  onDelete={() => handleDelete(gmailIntegration.id)}
                  showReconnectHint
                />
              ) : null}
            </CardContent>
          </Card>
        </div>
      </ExploreShell>
    </IntegrationsSkeleton>
  );
}

type ConnectedGmailIntegrationProps = {
  integration: IntegrationRecord;
  currentContractVersion?: number;
  busyAction: string | null;
  onSync: () => void;
  onDelete: () => void;
  showReconnectHint?: boolean;
};

function isPushWatchInactive(watchExpiration: Date | null): boolean {
  return !watchExpiration || watchExpiration.getTime() <= Date.now();
}

function ConnectedGmailIntegration({
  integration,
  currentContractVersion,
  busyAction,
  onSync,
  onDelete,
  showReconnectHint = false,
}: ConnectedGmailIntegrationProps) {
  const isBusy = busyAction !== null;
  const needsInitialSync = !integration.lastSyncAt && !showReconnectHint;
  const pushWatchInactive = isPushWatchInactive(integration.watchExpiration);
  const contractVersionOutdated =
    currentContractVersion !== undefined && integration.contractVersion < currentContractVersion;

  return (
    <>
      <dl className="m-0 grid gap-2 sm:grid-cols-2">
        <MetaItem label="Last sync">
          {integration.lastSyncAt
            ? formatEntityDate(integration.lastSyncAt)
            : "Waiting for first sync"}
        </MetaItem>
        {pushWatchInactive ? (
          <MetaItem label="Real-time sync">
            {integration.watchExpiration
              ? `Inactive since ${formatEntityDate(integration.watchExpiration)}`
              : "Not active"}
          </MetaItem>
        ) : null}
        {contractVersionOutdated ? (
          <MetaItem label="Schema update">Will apply on the next sync</MetaItem>
        ) : null}
      </dl>

      {showReconnectHint ? (
        <p className="m-0 text-sm text-muted-foreground">
          Reconnect Google above to restore access. Your integration settings are kept.
        </p>
      ) : null}

      {integration.lastSyncError ? (
        <p className="m-0 text-sm text-destructive">{integration.lastSyncError}</p>
      ) : null}

      {needsInitialSync ? (
        <Alert>
          <AlertDescription>
            Gmail is connected but no emails have been imported yet. Click Sync now to fetch your
            recent messages.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {needsInitialSync ? (
          <Button type="button" onClick={onSync} disabled={isBusy} size="sm">
            <RefreshCw className="size-4" aria-hidden />
            {busyAction === "sync" ? "Syncing…" : "Sync now"}
          </Button>
        ) : null}

        <Button type="button" onClick={onDelete} disabled={isBusy} size="sm" variant="destructive">
          <Trash2 className="size-4" aria-hidden />
          {busyAction === "delete" ? "Removing…" : "Remove"}
        </Button>

        <OntologyEntityButton name="email" size="sm" />
      </div>
    </>
  );
}

function StatusBadge({ status }: { status: IntegrationStatus }) {
  const label =
    status === "connected"
      ? "Connected"
      : status === "disconnected"
        ? "Disconnected"
        : status === "syncing"
          ? "Syncing"
          : "Error";

  const variant =
    status === "connected" ? "default" : status === "error" ? "destructive" : "secondary";

  return <Badge variant={variant}>{label}</Badge>;
}

function MetaItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="m-0 text-xs uppercase tracking-[0.14em] text-muted-foreground">{label}</dt>
      <dd className="m-0 mt-1">{children}</dd>
    </div>
  );
}
