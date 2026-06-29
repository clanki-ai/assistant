import { lazy, Suspense } from "react";
import { HeadContent, Scripts, createRootRoute } from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { TanStackDevtools } from "@tanstack/react-devtools";

import { getDocumentThemeClass } from "#/lib/document-theme.ts";
import { THEME_INIT_SCRIPT } from "#/lib/theme.ts";
import NotFoundPage from "#/components/NotFoundPage.tsx";
import SentryErrorBoundary from "#/components/SentryErrorBoundary.tsx";
import reactFlowCss from "@xyflow/react/dist/style.css?url";
import appCss from "../styles.css?url";

const SentryClient = lazy(() => import("#/components/SentryClient.tsx"));

export const Route = createRootRoute({
  notFoundComponent: NotFoundPage,
  head: () => ({
    meta: [
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        content:
          "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content",
      },
      {
        title: "Ontology",
      },
      {
        name: "description",
        content: "Ontology workspace",
      },
      {
        name: "theme-color",
        content: "#ffffff",
      },
      {
        name: "apple-mobile-web-app-capable",
        content: "yes",
      },
      {
        name: "apple-mobile-web-app-status-bar-style",
        content: "default",
      },
      {
        name: "apple-mobile-web-app-title",
        content: "Ontology",
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: reactFlowCss,
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "apple-touch-icon",
        href: "/apple-touch-icon.png",
      },
    ],
  }),
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: React.ReactNode }) {
  const themeClass = getDocumentThemeClass();

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={themeClass}
      style={themeClass ? { colorScheme: themeClass } : undefined}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body className="font-sans antialiased [overflow-wrap:anywhere]">
        <SentryErrorBoundary>
          <Suspense fallback={null}>
            <SentryClient />
          </Suspense>
          {children}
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
        <Scripts />
      </body>
    </html>
  );
}
