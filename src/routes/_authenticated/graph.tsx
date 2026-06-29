import { Link, createFileRoute } from "@tanstack/react-router";
import { useLiveQuery } from "@tanstack/react-db";
import { Share2 } from "lucide-react";

import AppHeader from "#/components/AppHeader.tsx";
import { ClientCollectionRoute } from "#/components/collection/CollectionPage.tsx";
import { OntologyGraph } from "#/components/graph/OntologyGraph.tsx";
import {
  entitiesCollection,
  linksCollection,
  prefetchEntities,
  prefetchLinks,
} from "#/lib/db/ontology.ts";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/graph")({
  loader: async () => {
    await Promise.all([prefetchEntities(), prefetchLinks()]);
  },
  component: GraphRoute,
});

function GraphShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-dvh flex-col bg-background">
      <AppHeader />
      <main className="relative flex-1 overflow-hidden">{children}</main>
    </div>
  );
}

function GraphStatus({ message }: { message: string }) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <p className="m-0 text-sm text-muted-foreground">{message}</p>
    </div>
  );
}

function GraphRoute() {
  return (
    <ClientCollectionRoute
      fallback={<GraphShell>{<GraphStatus message="Loading graph…" />}</GraphShell>}
    >
      <GraphPage />
    </ClientCollectionRoute>
  );
}

function GraphPage() {
  const { data: entities, isReady: entitiesReady } = useLiveQuery((q) =>
    q.from({ entity: entitiesCollection }),
  );
  const { data: links, isReady: linksReady } = useLiveQuery((q) =>
    q.from({ link: linksCollection }),
  );

  if (!entitiesReady || !linksReady) {
    return (
      <GraphShell>
        <GraphStatus message="Loading graph…" />
      </GraphShell>
    );
  }

  if (entities.length === 0) {
    return (
      <GraphShell>
        <div className="flex h-full items-center justify-center p-6">
          <Card>
            <div className="flex max-w-sm flex-col items-center gap-3 px-6 py-10 text-center">
              <Share2 className="size-8 text-muted-foreground" aria-hidden />
              <p className="m-0 text-sm text-muted-foreground">
                No entities yet. Use chat to create your first entity, then come back to see the
                ontology graph.
              </p>
              <Link to="/" className={cn(buttonVariants())}>
                Open chat
              </Link>
            </div>
          </Card>
        </div>
      </GraphShell>
    );
  }

  return (
    <GraphShell>
      <OntologyGraph entities={entities} links={links} />
    </GraphShell>
  );
}
