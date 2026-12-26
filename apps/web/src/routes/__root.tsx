import { Outlet, createRootRoute } from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { TanStackDevtools } from "@tanstack/react-devtools";

import { ErrorScreen } from "#/components/ErrorPage.tsx";
import { NotFoundPage } from "#/components/NotFoundPage.tsx";
import { SentryErrorBoundary } from "#/components/SentryErrorBoundary.tsx";

export const Route = createRootRoute({
  notFoundComponent: NotFoundPage,
  errorComponent: ErrorScreen,
  component: RootLayout,
});

function RootLayout() {
  return (
    <>
      <SentryErrorBoundary>
        <Outlet />
      </SentryErrorBoundary>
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
