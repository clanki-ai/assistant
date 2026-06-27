import { createFileRoute } from "@tanstack/react-router";

import { CollectionSkeleton } from "#/components/collection/CollectionSkeleton.tsx";
import {
  fixtureAutomation,
  fixtureAutomationRuns,
  fixtureEntities,
  fixtureEntity,
  fixtureGmailIntegration,
  fixtureIntegrationType,
  fixtureLinks,
  fixtureRow,
  fixtureRows,
} from "#/components/collection/fixtures.ts";
import {
  AutomationDetailView,
  AutomationRunsView,
  AutomationsIndexView,
  EntityDetailView,
  EntityRowView,
  EntityRowsSection,
  EntitiesIndexView,
  IntegrationsView,
} from "#/components/collection/views.tsx";
import { asOntologyEvent } from "#/lib/automations/display.ts";
import { getEntityListColumns } from "#/lib/entities/display.ts";
import NotFoundPage from "#/components/NotFoundPage.tsx";

const entityListBackTo = { to: "/entities" as const, label: "Back to entities" };
const automationsBackTo = { to: "/automations" as const, label: "Back to automations" };

export const Route = createFileRoute("/bones")({
  component: BonesCapturePage,
});

function BonesCapturePage() {
  if (!import.meta.env.DEV) {
    return <NotFoundPage />;
  }

  const displayColumns = getEntityListColumns(fixtureEntity.columns).filter(
    (column) => !column.name.endsWith("_id"),
  );
  const tableColumns = getEntityListColumns(fixtureEntity.columns);
  const fixtureRuns = fixtureAutomationRuns.map((run) => ({
    ...run,
    triggerSnapshot: asOntologyEvent(run.triggerSnapshot),
  }));

  return (
    <div className="space-y-16">
      <CollectionSkeleton
        name="entities-index"
        loading
        fixture={<EntitiesIndexView entities={fixtureEntities} links={fixtureLinks} />}
      />

      <CollectionSkeleton
        name="entity-detail"
        loading
        fixture={
          <EntityDetailView
            entity={fixtureEntity}
            rows={[]}
            links={fixtureLinks}
            backTo={entityListBackTo}
          />
        }
      />

      <CollectionSkeleton
        name="entity-detail-rows"
        loading
        fixture={
          <EntityRowsSection
            entity={fixtureEntity}
            rows={fixtureRows}
            displayColumns={displayColumns}
            tableColumns={tableColumns}
          />
        }
      />

      <CollectionSkeleton
        name="entity-row"
        loading
        fixture={<EntityRowView entity={fixtureEntity} row={fixtureRow} links={fixtureLinks} />}
      />

      <CollectionSkeleton
        name="automations-index"
        loading
        fixture={<AutomationsIndexView automations={[fixtureAutomation]} />}
      />

      <CollectionSkeleton
        name="automation-detail"
        loading
        fixture={<AutomationDetailView automation={fixtureAutomation} backTo={automationsBackTo} />}
      />

      <CollectionSkeleton
        name="automation-runs"
        loading
        fixture={<AutomationRunsView automation={fixtureAutomation} runs={fixtureRuns} />}
      />

      <CollectionSkeleton
        name="integrations-index"
        loading
        fixture={
          <IntegrationsView
            integration={fixtureGmailIntegration}
            integrationType={fixtureIntegrationType}
          />
        }
      />
    </div>
  );
}
