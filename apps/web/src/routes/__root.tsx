import { ErrorBoundary } from "@sentry/react";
import { Outlet, createRootRoute } from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { TanStackDevtools } from "@tanstack/react-devtools";

import { CrashScreen, ErrorScreen } from "#/components/ErrorPage.tsx";
import { NotFoundPage } from "#/components/NotFoundPage.tsx";

export const Route = createRootRoute({
  notFoundComponent: NotFoundPage,
  errorComponent: ErrorScreen,
  component: RootLayout,
});

function RootLayout() {
  return (
    <>
      <ErrorBoundary fallback={<CrashScreen />}>
        <Outlet />
      </ErrorBoundary>
      <TanStackDevtools
        config={{
          position: "bottom-right",
        }}
        plugins={[
          {
            name: "Tanstack Router",
            render: <TanStackRouterDevtoolsPanel />,
          },
        ]}
      />
    </>
  );
}
