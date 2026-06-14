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
  listIntegrationRuns,
  refreshIntegration,
} from "#/lib/integrations/client.ts";
import { loadIntegrationsPage } from "#/lib/integrations/explore.functions.ts";
import { GMAIL_READONLY_SCOPE } from "#/lib/integrations/gmail/scopes.ts";
import type { IntegrationStatus, IntegrationSyncRunRecord } from "#/lib/integrations/types.ts";

export const Route = createFileRoute("/_authenticated/integrations/")({
  loader: () => loadIntegrationsPage(),
  component: IntegrationsPage,
});

function IntegrationsPage() {
  const router = useRouter();
  const { integrations, types, gmailAuth } = Route.useLoaderData();
  const gmailIntegration = integrations.find((integration) => integration.type === "gmail");
  const gmailType = types.find((type) => type.type === "gmail");

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [runs, setRuns] = useState<IntegrationSyncRunRecord[] | null>(null);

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

  const handleLoadRuns = (id: number) => {
    void runAction("load-runs", async () => {
      const latestRuns = await listIntegrationRuns(id);
      setRuns(latestRuns);
    });
  };

  const handleDelete = (id: number) => {
    void runAction("delete", async () => {
      await deleteIntegration(id);
      setRuns(null);
      await reload();
    });
  };

  return (
    <ExploreShell title="Integrations">
      <div className="rise-in space-y-6">
        <div className="space-y-2">
          <h1 className="demo-title display-title">Integrations</h1>
          <p className="demo-muted m-0 text-sm leading-relaxed">
            Connect Gmail and keep email rows up to date in the background. Sync runs automatically
            every few minutes.
          </p>
        </div>

        {error ? (
          <p className="m-0 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        ) : null}

        <section className="demo-panel space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface)] text-[var(--sea-ink)]">
              <Mail className="size-5" aria-hidden />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="m-0 text-base font-semibold text-[var(--sea-ink)]">
                {gmailType?.displayName ?? "Gmail"}
              </h2>
              <p className="demo-muted m-0 text-sm">
                {gmailType?.description ?? "Import email messages and contacts into the ontology."}
              </p>
            </div>
          </div>

          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            <StepItem
              step={1}
              title="Authorize Gmail"
              description="Grant read-only Gmail access to your Google account."
              done={gmailAuth.hasGmailScope}
            >
              <button
                type="button"
                onClick={handleConnectGmail}
                disabled={busyAction !== null || gmailAuth.hasGmailScope}
                className="demo-button inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <PlugZap className="size-4" aria-hidden />
                {gmailAuth.hasGmailScope
                  ? "Gmail authorized"
                  : busyAction === "connect-gmail"
                    ? "Redirecting…"
                    : gmailAuth.hasGoogleAccount
                      ? "Grant Gmail access"
                      : "Connect Google account"}
              </button>
            </StepItem>

            <StepItem
              step={2}
              title="Create integration"
              description="Registers Gmail-owned email and person entities in your ontology."
              done={Boolean(gmailIntegration)}
            >
              <button
                type="button"
                onClick={handleCreateGmail}
                disabled={
                  busyAction !== null || !gmailAuth.hasGmailScope || Boolean(gmailIntegration)
                }
                className="demo-button inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busyAction === "create-gmail" ? "Creating…" : "Add Gmail integration"}
              </button>
            </StepItem>

            {gmailIntegration ? (
              <StepItem
                step={3}
                title="Explore"
                description="Gmail syncs automatically in the background. Open the email entity to inspect rows."
                done={Boolean(gmailIntegration.lastSyncAt)}
              >
                <IntegrationActions
                  busyAction={busyAction}
                  onRefresh={() => handleRefresh(gmailIntegration.id)}
                  onLoadRuns={() => handleLoadRuns(gmailIntegration.id)}
                  onDelete={() => handleDelete(gmailIntegration.id)}
                />
              </StepItem>
            ) : null}
          </ol>
        </section>

        {gmailIntegration ? (
          <section className="space-y-3">
            <h2 className="demo-section-title">Integration status</h2>
            <div className="demo-list-item space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-[var(--sea-ink)]">
                  {gmailIntegration.displayName}
                </span>
                <StatusPill status={gmailIntegration.status} />
              </div>

              <dl className="m-0 grid gap-2 sm:grid-cols-2">
                <MetaItem label="Last sync">
                  {gmailIntegration.lastSyncAt
                    ? formatEntityDate(gmailIntegration.lastSyncAt)
                    : "Waiting for first background sync"}
                </MetaItem>
                <MetaItem label="Contract version">{gmailIntegration.contractVersion}</MetaItem>
              </dl>

              {gmailIntegration.lastSyncError ? (
                <p className="m-0 text-red-600 dark:text-red-400">
                  {gmailIntegration.lastSyncError}
                </p>
              ) : null}

              {runs && runs.length > 0 ? (
                <div className="space-y-2">
                  <p className="demo-muted m-0 text-xs uppercase tracking-[0.14em]">Recent runs</p>
                  <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {runs
                      .slice()
                      .reverse()
                      .map((run) => (
                        <li key={run.id}>
                          <SyncRunSummary run={run} compact />
                        </li>
                      ))}
                  </ul>
                </div>
              ) : null}

              <Link
                to="/entities/$entity"
                params={{ entity: "email" }}
                className="demo-button inline-flex w-fit no-underline"
              >
                View email rows
              </Link>
            </div>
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
    <li className="demo-list-item space-y-3">
      <div className="flex items-start gap-3">
        <span
          className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
            done
              ? "bg-[color-mix(in_oklab,var(--lagoon-deep)_18%,transparent)] text-[var(--sea-ink)]"
              : "bg-[var(--surface)] text-[var(--sea-ink-soft)]"
          }`}
        >
          {step}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="m-0 font-medium text-[var(--sea-ink)]">{title}</p>
          <p className="demo-muted m-0 text-sm">{description}</p>
        </div>
      </div>
      {children}
    </li>
  );
}

type IntegrationActionsProps = {
  busyAction: string | null;
  onRefresh: () => void;
  onLoadRuns: () => void;
  onDelete: () => void;
};

function IntegrationActions({
  busyAction,
  onRefresh,
  onLoadRuns,
  onDelete,
}: IntegrationActionsProps) {
  const isBusy = busyAction !== null;

  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        onClick={onRefresh}
        disabled={isBusy}
        className="demo-button inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <RefreshCw className="size-4" aria-hidden />
        {busyAction === "refresh" ? "Refreshing…" : "Refresh status"}
      </button>

      <button
        type="button"
        onClick={onLoadRuns}
        disabled={isBusy}
        className="rounded-xl border border-[var(--line)] px-3 py-2 text-sm font-medium text-[var(--sea-ink)] transition-colors hover:bg-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busyAction === "load-runs" ? "Loading…" : "Load sync history"}
      </button>

      <button
        type="button"
        onClick={onDelete}
        disabled={isBusy}
        className="inline-flex items-center gap-2 rounded-xl border border-red-500/30 px-3 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-60 dark:text-red-300"
      >
        <Trash2 className="size-4" aria-hidden />
        {busyAction === "delete" ? "Removing…" : "Remove"}
      </button>
    </div>
  );
}

function StatusPill({ status }: { status: IntegrationStatus }) {
  const label =
    status === "connected"
      ? "Connected"
      : status === "disconnected"
        ? "Disconnected"
        : status === "syncing"
          ? "Syncing"
          : "Error";

  const className =
    status === "connected"
      ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
      : status === "disconnected"
        ? "bg-amber-500/15 text-amber-900 dark:text-amber-200"
        : status === "syncing"
          ? "bg-sky-500/15 text-sky-900 dark:text-sky-200"
          : "bg-red-500/15 text-red-800 dark:text-red-300";

  return <span className={`demo-pill ${className}`}>{label}</span>;
}

function MetaItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="demo-muted m-0 text-xs uppercase tracking-[0.14em]">{label}</dt>
      <dd className="m-0 mt-1 text-[var(--sea-ink)]">{children}</dd>
    </div>
  );
}

function SyncRunSummary({
  run,
  compact = false,
}: {
  run: IntegrationSyncRunRecord;
  compact?: boolean;
}) {
  const { stats } = run;

  return (
    <div className={compact ? "rounded-xl border border-[var(--line)] px-3 py-2" : "space-y-2"}>
      <p className={`m-0 ${compact ? "text-xs" : "text-sm"} text-[var(--sea-ink-soft)]`}>
        <span className="font-medium text-[var(--sea-ink)]">{run.status}</span>
        {" · "}
        {formatEntityDate(run.startedAt)}
        {run.finishedAt ? ` → ${formatEntityDate(run.finishedAt)}` : ""}
      </p>
      <p className={`m-0 ${compact ? "text-xs" : "text-sm"} demo-muted`}>
        fetched {stats.fetched}, inserted {stats.inserted}, updated {stats.updated}
        {stats.deleted ? `, deleted ${stats.deleted}` : ""}, skipped {stats.skipped}
        {stats.errors ? `, errors ${stats.errors}` : ""}
      </p>
    </div>
  );
}
