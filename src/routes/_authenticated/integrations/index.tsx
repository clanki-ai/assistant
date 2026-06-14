import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { Mail, PlugZap, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";

import ExploreShell from "#/components/ExploreShell.tsx";
import { resolveOAuthCallbackUrl } from "#/lib/auth-config.ts";
import { authClient } from "#/lib/auth-client.ts";
import { formatEntityDate } from "#/lib/entities/display.ts";
import {
  createIntegration,
  deleteIntegration,
  refreshIntegration,
} from "#/lib/integrations/client.ts";
import { loadIntegrationsPage } from "#/lib/integrations/explore.functions.ts";
import { GMAIL_READONLY_SCOPE } from "#/lib/integrations/gmail/scopes.ts";
import type { IntegrationStatus } from "#/lib/integrations/types.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/integrations/")({
  loader: () => loadIntegrationsPage(),
  component: IntegrationsPage,
});

function IntegrationsPage() {
  const router = useRouter();
  const { integrations, types, gmailAuth } = Route.useLoaderData();
  const gmailIntegration = integrations.at(0);
  const gmailType = types.at(0);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = async () => {
    await router.invalidate();
  };

  const runAction = async (actionKey: string, action: () => Promise<void>) => {
    setBusyAction(actionKey);
    setError(null);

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
      await reload();
    });
  };

  const handleRefresh = (id: number) => {
    void runAction("refresh", async () => {
      await refreshIntegration(id);
      await reload();
    });
  };

  const handleDelete = (id: number) => {
    void runAction("delete", async () => {
      await deleteIntegration(id);
      await reload();
    });
  };

  return (
    <ExploreShell>
      <div className="space-y-6">
        <div className="space-y-2">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Integrations</h1>
          <p className="m-0 text-sm text-muted-foreground">
            Connect Gmail and keep email rows up to date via Gmail push notifications. New mail
            triggers a background sync instead of polling on a fixed schedule.
          </p>
        </div>

        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        <Card>
          <CardHeader>
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
                <Mail className="size-5" aria-hidden />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <CardTitle>{gmailType?.displayName ?? "Gmail"}</CardTitle>
                <CardDescription>
                  {gmailType?.description ??
                    "Import email messages and contacts into the ontology."}
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-3">
            <StepItem
              step={1}
              title="Authorize Gmail"
              description="Grant read-only Gmail access to your Google account."
              done={gmailAuth.hasGmailScope}
            >
              <Button
                type="button"
                onClick={handleConnectGmail}
                disabled={busyAction !== null || gmailAuth.hasGmailScope}
              >
                <PlugZap className="size-4" aria-hidden />
                {gmailAuth.hasGmailScope
                  ? "Gmail authorized"
                  : busyAction === "connect-gmail"
                    ? "Redirecting…"
                    : gmailAuth.hasGoogleAccount
                      ? "Grant Gmail access"
                      : "Connect Google account"}
              </Button>
            </StepItem>

            <StepItem
              step={2}
              title="Create integration"
              description="Registers Gmail-owned email and person entities in your ontology."
              done={Boolean(gmailIntegration)}
            >
              <Button
                type="button"
                onClick={handleCreateGmail}
                disabled={
                  busyAction !== null || !gmailAuth.hasGmailScope || Boolean(gmailIntegration)
                }
              >
                {busyAction === "create-gmail" ? "Creating…" : "Add Gmail integration"}
              </Button>
            </StepItem>

            {gmailIntegration ? (
              <StepItem
                step={3}
                title="Explore"
                description="Gmail syncs when new mail arrives. Open the email entity to inspect rows."
                done={Boolean(gmailIntegration.lastSyncAt)}
              >
                <IntegrationActions
                  busyAction={busyAction}
                  onRefresh={() => handleRefresh(gmailIntegration.id)}
                  onDelete={() => handleDelete(gmailIntegration.id)}
                />
              </StepItem>
            ) : null}
          </CardContent>
        </Card>

        {gmailIntegration ? (
          <section className="space-y-3">
            <h2 className="text-base font-medium">Integration status</h2>
            <Card>
              <CardContent className="space-y-3 py-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{gmailIntegration.displayName}</span>
                  <StatusBadge status={gmailIntegration.status} />
                </div>

                <dl className="m-0 grid gap-2 sm:grid-cols-2">
                  <MetaItem label="Last sync">
                    {gmailIntegration.lastSyncAt
                      ? formatEntityDate(gmailIntegration.lastSyncAt)
                      : "Waiting for first sync"}
                  </MetaItem>
                  <MetaItem label="Push watch">
                    {gmailIntegration.watchExpiration
                      ? `Active until ${formatEntityDate(gmailIntegration.watchExpiration)}`
                      : "Not active"}
                  </MetaItem>
                  <MetaItem label="Contract version">{gmailIntegration.contractVersion}</MetaItem>
                </dl>

                {gmailIntegration.lastSyncError ? (
                  <p className="m-0 text-sm text-destructive">{gmailIntegration.lastSyncError}</p>
                ) : null}

                <Link
                  to="/entities/$entity"
                  params={{ entity: "email" }}
                  className={cn(buttonVariants(), "inline-flex w-fit")}
                >
                  View email rows
                </Link>
              </CardContent>
            </Card>
          </section>
        ) : null}
      </div>
    </ExploreShell>
  );
}

type StepItemProps = {
  step: number;
  title: string;
  description: string;
  done: boolean;
  children: React.ReactNode;
};

function StepItem({ step, title, description, done, children }: StepItemProps) {
  return (
    <div className="rounded-xl border border-border p-4">
      <div className="mb-3 flex items-start gap-3">
        <span
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
            done ? "bg-primary/15 text-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          {step}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="m-0 font-medium">{title}</p>
          <p className="m-0 text-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

type IntegrationActionsProps = {
  busyAction: string | null;
  onRefresh: () => void;
  onDelete: () => void;
};

function IntegrationActions({ busyAction, onRefresh, onDelete }: IntegrationActionsProps) {
  const isBusy = busyAction !== null;

  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" onClick={onRefresh} disabled={isBusy} size="sm">
        <RefreshCw className="size-4" aria-hidden />
        {busyAction === "refresh" ? "Refreshing…" : "Refresh status"}
      </Button>

      <Button type="button" onClick={onDelete} disabled={isBusy} size="sm" variant="destructive">
        <Trash2 className="size-4" aria-hidden />
        {busyAction === "delete" ? "Removing…" : "Remove"}
      </Button>
    </div>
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
