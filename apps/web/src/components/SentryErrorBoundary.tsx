import { ErrorBoundary } from "@sentry/react";
import type { ReactNode } from "react";

import { CrashScreen } from "#/components/ErrorPage.tsx";

export function SentryErrorBoundary({ children }: { children: ReactNode }) {
  return <ErrorBoundary fallback={<CrashScreen />}>{children}</ErrorBoundary>;
}
