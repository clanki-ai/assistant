import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { History, Trash2 } from "lucide-react";
import { useState } from "react";

import { preload } from "@clanki/client/cache";
import {
  automationsQuery,
  deleteAutomation,
  updateAutomation,
} from "@clanki/client/data/automations";
import { mcpServersQuery } from "@clanki/client/data/mcp-servers";
import { useMutation, useQuery } from "@clanki/client/react";
import { CollectionStatusCard } from "#/components/collection/CollectionPage.tsx";
import { parseAutomationId } from "#/components/automations/automation-id.ts";
import { ModelPicker } from "#/components/ModelPicker.tsx";
import { Page, PageTitle } from "#/components/Page.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { SwitchItem } from "#/components/settings/SwitchItem.tsx";
import { ApprovalBlocks } from "#/components/tool-approval/ApprovalBlocks.tsx";
import { client } from "#/lib/client.ts";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { callsTool, describeDefinition } from "@clanki/contracts/chats/tool-approval/automation";
import type { AutomationDefinition } from "@clanki/contracts/automations/types";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";

const automationBackTo = { to: "/automations" as const, label: "Automations" };

export const Route = createFileRoute("/_authenticated/automations/$id/")({
  loader: () => client.run(preload(automationsQuery())),
  component: AutomationDetailPage,
});

function AutomationDetailPage() {
  const navigate = useNavigate();
  const { id } = Route.useParams();
  const automationId = parseAutomationId(id);
  const { data: automations, error } = useQuery(automationsQuery());
  const automation = automations?.find((candidate) => candidate.id === automationId);
  const save = useMutation(updateAutomation);
  const changeModel = useMutation(updateAutomation);
  const remove = useMutation(deleteAutomation);
  const [isConfirming, setIsConfirming] = useState(false);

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
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <PageTitle>{automation.name}</PageTitle>
            {automation.description ? (
              <p className="m-0 text-sm">{automation.description}</p>
            ) : null}
          </div>
          <Link
            to="/automations/$id/runs"
            params={{ id: String(automation.id) }}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            <History aria-hidden />
            Recent runs
          </Link>
        </div>

        <ErrorAlert title="Could not refresh the automation" error={error} />

        <ItemGroup>
          <SwitchItem
            title="Run this automation"
            description={
              automation.nextRunAt === null
                ? undefined
                : `Next run ${formatEntityDate(automation.nextRunAt)}`
            }
            isOn={automation.enabled}
            isChanging={save.isPending}
            onChange={(enabled) => save.run({ id: automation.id, input: { enabled } })}
          >
            <ErrorAlert title="Could not turn the automation on or off" error={save.error} />
          </SwitchItem>
          {automation.definition.steps.some(
            ({ type }) => type === "run_agent" || type === "start_task",
          ) ? (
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
          ) : null}
        </ItemGroup>
        <ErrorAlert title="Could not change the model" error={changeModel.error} />

        <section className="space-y-3">
          <h2 className="font-heading text-base font-medium">What it does</h2>
          <Definition definition={automation.definition} />
        </section>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="m-0 text-xs text-muted-foreground">
            Created {formatEntityDate(automation.createdAt)} · Updated{" "}
            {formatEntityDate(automation.updatedAt)}
          </p>
          <Button
            variant="destructive"
            size="sm"
            disabled={remove.isPending}
            onClick={() => setIsConfirming(true)}
          >
            <Trash2 aria-hidden />
            {remove.isPending ? "Deleting…" : "Delete"}
          </Button>
        </div>
        <ErrorAlert title="Could not delete the automation" error={remove.error} />
        <ConfirmDialog
          open={isConfirming}
          onOpenChange={setIsConfirming}
          title={`Delete “${automation.name}”?`}
          action="Delete"
          isDestructive
          onConfirm={() =>
            remove.run(automation.id, {
              onSuccess: () => void navigate({ to: "/automations" }),
            })
          }
        >
          It stops running, and its list of runs is gone too.
        </ConfirmDialog>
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
