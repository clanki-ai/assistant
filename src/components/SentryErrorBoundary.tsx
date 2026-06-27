import { ErrorBoundary } from "@sentry/react";
import type { ReactNode } from "react";

function SentryErrorFallback() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-6 text-center">
      <div>
        <h1 className="text-lg font-semibold text-foreground">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          An unexpected error occurred. Please refresh the page.
        </p>
      </div>
    </div>
  );
}

export default function SentryErrorBoundary({ children }: { children: ReactNode }) {
  return <ErrorBoundary fallback={<SentryErrorFallback />}>{children}</ErrorBoundary>;
}
