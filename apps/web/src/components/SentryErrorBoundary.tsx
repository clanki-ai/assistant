import { ErrorBoundary } from "@sentry/react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";

function SentryErrorFallback() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-6 text-center">
      <div>
        <h1 className="text-lg font-semibold text-foreground">Clanki could not show this page</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong in the browser or on the server. If this keeps happening, the browser
          console or the server log may say why.
        </p>
        <Button className="mt-4" onClick={() => window.location.reload()}>
          Try again
        </Button>
      </div>
    </div>
  );
}

export default function SentryErrorBoundary({ children }: { children: ReactNode }) {
  return <ErrorBoundary fallback={<SentryErrorFallback />}>{children}</ErrorBoundary>;
}
