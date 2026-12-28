import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { History, Power, Trash2 } from "lucide-react";

import { preload } from "@clanki/client/cache";
import {
  automationsQuery,
  deleteAutomation,
  refreshAutomations,
  updateAutomation,
} from "@clanki/client/data/automations";
import { mcpServersQuery } from "@clanki/client/data/mcp-servers";
import { useMutation, useQuery } from "@clanki/client/react";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { parseAutomationId } from "#/components/automations/automation-id.ts";
import { ModelPicker } from "#/components/ModelPicker.tsx";
import { Page } from "#/components/Page.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ApprovalBlocks } from "#/components/tool-approval/ApprovalBlocks.tsx";
import { client } from "#/lib/client.ts";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { callsTool, describeDefinition } from "@clanki/contracts/chats/tool-approval/automation";
import type { AutomationDefinition } from "@clanki/contracts/automations/types";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
            {automation.enabled && automation.nextRunAt
              ? ` · Next run ${formatEntityDate(automation.nextRunAt)}`
              : ""}
          </p>
        </div>

        <ErrorAlert title="Could not refresh the automation" error={error} />
        <ErrorAlert title="Could not turn the automation on or off" error={save.error} />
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
            {automation.enabled ? "On" : "Off"}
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

        {automation.definition.steps.some(
          ({ type }) => type === "run_agent" || type === "start_task",
        ) ? (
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
          <h2 className="text-base font-medium">What it does</h2>
          <Definition definition={automation.definition} />
        </section>
      </div>
    </Page>
  );
}

function Definition({ definition }: { definition: AutomationDefinition }) {
  const usesServices = callsTool(definition);
  const connected = useQuery(usesServices ? mcpServersQuery() : null);
  const services = usesServices ? connected.data : [];

  return (
    <>
      <ErrorAlert title="Could not load the services that this uses" error={connected.error} />
      {services ? (
        <Card>
          <CardContent>
            <ApprovalBlocks steps={describeDefinition(definition, services)} blocks={[]} />
          </CardContent>
        </Card>
      ) : connected.error ? null : (
        <CollectionStatusCard message="Loading the steps…" />
      )}
    </>
  );
}
