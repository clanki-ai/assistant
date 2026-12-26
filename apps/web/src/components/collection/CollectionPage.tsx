import { ClientOnly } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Page } from "#/components/Page.tsx";
import { Card, CardContent } from "@/components/ui/card";

type BackTo = NonNullable<Parameters<typeof Page>[0]["backTo"]>;

export function ClientCollectionRoute({
  fallback,
  children,
}: {
  fallback: ReactNode;
  children: ReactNode;
}) {
  return <ClientOnly fallback={fallback}>{children}</ClientOnly>;
}

export function CollectionStatusCard({ message }: { message: string }) {
  return (
    <Card>
      <CardContent className="py-8 text-center text-sm text-muted-foreground">
        {message}
      </CardContent>
    </Card>
  );
}

export function CollectionStatusPage({
  backTo,
  message,
  header,
}: {
  backTo?: BackTo;
  message: string;
  header?: ReactNode;
}) {
  const hasHeader = Boolean(header);
  const content = (
    <>
      {header}
      <CollectionStatusCard message={message} />
    </>
  );

  return (
    <Page backTo={backTo}>{hasHeader ? <div className="space-y-5">{content}</div> : content}</Page>
  );
}
