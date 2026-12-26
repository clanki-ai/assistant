import { type ErrorComponentProps, useRouter } from "@tanstack/react-router";

import { isClientError } from "@clanki/client/errors";
import { PageBar } from "#/components/Page.tsx";
import { Button } from "@/components/ui/button";

function ErrorMessage({ reason, onRetry }: { reason?: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex max-w-md flex-col items-center gap-4 text-center">
      <h1 className="m-0 font-heading text-lg font-semibold">Clanki could not show this page</h1>
      <p className="m-0 text-sm text-muted-foreground">
        {reason ??
          "Something went wrong in the browser or on the server. If this keeps happening, the browser console or the server log may say why."}
      </p>
      <Button type="button" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

function reload() {
  window.location.reload();
}

function RouteErrorMessage({ error }: Pick<ErrorComponentProps, "error">) {
  const router = useRouter();
  // Loading the data again does not help when the page itself broke.
  return isClientError(error) ? (
    <ErrorMessage reason={error.message} onRetry={() => void router.invalidate()} />
  ) : (
    <ErrorMessage onRetry={reload} />
  );
}

/** Takes the place of a page that failed, next to the sidebar. */
export function ErrorPage({ error }: ErrorComponentProps) {
  return (
    <>
      <PageBar />
      <main className="flex flex-1 items-center justify-center px-4 pb-12">
        <RouteErrorMessage error={error} />
      </main>
    </>
  );
}

const SCREEN_CLASS = "flex min-h-dvh items-center justify-center bg-background p-6 text-foreground";

/** For routes outside the layout with the sidebar, and for that layout itself. */
export function ErrorScreen({ error }: ErrorComponentProps) {
  return (
    <main className={SCREEN_CLASS}>
      <RouteErrorMessage error={error} />
    </main>
  );
}

/** For when the router itself does not work. */
export function CrashScreen() {
  return (
    <main className={SCREEN_CLASS}>
      <ErrorMessage onRetry={reload} />
    </main>
  );
}
