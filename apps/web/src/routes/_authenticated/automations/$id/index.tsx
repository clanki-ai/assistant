import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { History, Power, Trash2 } from "lucide-react";

import { preload } from "@clanki/client/cache";
import {
  automationsQuery,
  deleteAutomation,
  refreshAutomations,
  updateAutomation,
} from "@clanki/client/data/automations";
import { useMutation, useQuery } from "@clanki/client/react";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { parseAutomationId } from "#/components/automations/automation-id.ts";
import { ModelPicker } from "#/components/ModelPicker.tsx";
import { Page } from "#/components/Page.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { AutomationStepCard } from "#/components/automations/AutomationStepCard.tsx";
import { TriggerSummary } from "#/components/automations/TriggerSummary.tsx";
import { client } from "#/lib/client.ts";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { cn } from "@/lib/utils";

const automationBackTo = { to: "/automations" as const, label: "Back to automations" };

export const Route = createFileRoute("/_authenticated/automations/$id/")({
  loader: () => client.run(preload(automationsQuery())),
  component: AutomationDetailPage,
});

function AutomationDetailPage() {
  const navigate = useNavigate();
  const { id } = Route.useParams();
  const automationId = parseAutomationId(id);
  const { data: automations, error, isLoading } = useQuery(automationsQuery());
  const automation = automations?.find((candidate) => candidate.id === automationId);
  const save = useMutation(updateAutomation);
  const changeModel = useMutation(updateAutomation);
  const remove = useMutation(deleteAutomation);
  const refresh = useMutation(refreshAutomations);

  if (!automation) {
    return error ? (
      <Page backTo={automationBackTo}>
        <ErrorAlert title="Could not load the automation" error={error} />
      </Page>
    ) : (
      <Page backTo={automationBackTo}>
        <CollectionStatusCard
          message={automations ? "Automation not found." : "Loading automation…"}
        />
      </Page>
    );
  }

  return (
    <Page backTo={automationBackTo}>
      <div className="space-y-6">
        <div className="space-y-2">
          <h1 className="m-0 font-heading text-[clamp(1.5rem,5vw,2.25rem)] font-semibold tracking-tight">
            {automation.name}
          </h1>
          {automation.description ? (
            <p className="m-0 text-sm text-muted-foreground">{automation.description}</p>
          ) : null}
          <p className="m-0 text-xs text-muted-foreground">
            Created {formatEntityDate(automation.createdAt)} · Updated{" "}
            {formatEntityDate(automation.updatedAt)}
          </p>
        </div>

        <ErrorAlert title="Could not refresh the automation" error={error} />
        <ErrorAlert title="Could not enable or disable the automation" error={save.error} />
        <ErrorAlert title="Could not delete the automation" error={remove.error} />

        <div className="flex flex-wrap gap-2">
          <Button
            variant={automation.enabled ? "default" : "outline"}
            size="sm"
            disabled={remove.isPending}
            onClick={() => save.run({ id: automation.id, input: { enabled: !automation.enabled } })}
            className={cn(!automation.enabled && "text-muted-foreground")}
          >
            <Power className="size-4" aria-hidden />
            {automation.enabled ? "Enabled" : "Disabled"}
          </Button>
          <Link
            to="/automations/$id/runs"
            params={{ id: String(automation.id) }}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            <History className="size-4" aria-hidden />
            Recent runs
          </Link>
          <Button
            variant="destructive"
            size="sm"
            disabled={remove.isPending}
            onClick={() =>
              remove.run(automation.id, {
                onSuccess: () => void navigate({ to: "/automations" }),
              })
            }
          >
            <Trash2 className="size-4" aria-hidden />
            {remove.isPending ? "Deleting…" : "Delete"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={remove.isPending || isLoading}
            onClick={() => refresh.run()}
          >
            Refresh
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Trigger</CardTitle>
            <CardDescription>
              <TriggerSummary trigger={automation.definition.trigger} />
            </CardDescription>
            {automation.enabled && automation.nextRunAt ? (
              <CardDescription>Next run {formatEntityDate(automation.nextRunAt)}</CardDescription>
            ) : null}
          </CardHeader>
        </Card>

        {automation.definition.steps.some(({ type }) => type === "run_agent") ? (
          <ItemGroup>
            <Item>
              <ItemContent>
                <ItemTitle>Model</ItemTitle>
                <ItemDescription>For the steps that ask the AI.</ItemDescription>
              </ItemContent>
              <ItemActions className="min-w-0">
                <ModelPicker
                  label="Model for this automation"
                  value={automation.modelChoice}
                  variant="outline"
                  onChoose={(modelChoice) =>
                    changeModel.run({ id: automation.id, input: { modelChoice } })
                  }
                />
              </ItemActions>
            </Item>
          </ItemGroup>
        ) : null}
        <ErrorAlert title="Could not change the model" error={changeModel.error} />

        <section className="space-y-3">
          <h2 className="text-base font-medium">Steps</h2>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {automation.definition.steps.map((step) => (
              <li key={step.key}>
                <AutomationStepCard step={step} />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Page>
  );
}
