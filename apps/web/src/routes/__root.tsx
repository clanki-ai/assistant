import { lazy, Suspense } from "react";
import { HeadContent, Scripts, createRootRoute, useRouter } from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { TanStackDevtools } from "@tanstack/react-devtools";

import { SENTRY_CLIENT_DSN } from "#/lib/sentry/config.ts";
import { THEME_INIT_SCRIPT } from "#/lib/theme.ts";
import { ErrorScreen } from "#/components/ErrorPage.tsx";
import { NotFoundPage } from "#/components/NotFoundPage.tsx";
import { SentryErrorBoundary } from "#/components/SentryErrorBoundary.tsx";
import appCss from "../styles.css?url";

const SentryClient = lazy(async () => {
  const { SentryClient: component } = await import("#/components/SentryClient.tsx");
  return { default: component };
});

export const Route = createRootRoute({
  notFoundComponent: NotFoundPage,
  errorComponent: ErrorScreen,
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
        // Otherwise the browser looks up the host of every link in a mail or an answer.
        httpEquiv: "x-dns-prefetch-control",
        content: "off",
      },
      {
        title: "Clanki",
      },
      {
        name: "description",
        content: "A personal assistant that works on your own data",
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
        content: "Clanki",
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "apple-touch-icon",
        href: "/apple-touch-icon.png",
      },
      {
        rel: "manifest",
        href: "/manifest.webmanifest",
      },
    ],
  }),
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: React.ReactNode }) {
  const nonce = useRouter().options.ssr?.nonce;

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* oxlint-disable-next-line react/no-danger -- a constant script, which has to run before the page shows */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body className="font-sans antialiased [overflow-wrap:anywhere]">
        <SentryErrorBoundary>
          {SENTRY_CLIENT_DSN ? (
            <Suspense fallback={null}>
              <SentryClient />
            </Suspense>
          ) : null}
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
