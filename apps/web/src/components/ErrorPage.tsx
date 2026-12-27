import { type ErrorComponentProps, useRouter } from "@tanstack/react-router";

import { isClientError } from "@clanki/client/errors";
import { REPORT_URL } from "@clanki/contracts/report";
import { PageBar } from "#/components/Page.tsx";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function ErrorMessage({ reason, onRetry }: { reason?: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex max-w-md flex-col items-center gap-4 text-center">
      <h1 className="m-0 font-heading text-lg font-semibold">Clanki could not show this page</h1>
      <p className="m-0 text-sm text-muted-foreground">
        {reason ?? "Try again. If this keeps happening, report the problem."}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={onRetry}>Try again</Button>
        {reason === undefined ? (
          <a
            href={REPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(buttonVariants({ variant: "outline" }))}
          >
            Report the problem
          </a>
        ) : null}
      </div>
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

export function ErrorScreen({ error }: ErrorComponentProps) {
  return (
    <main className={SCREEN_CLASS}>
      <RouteErrorMessage error={error} />
    </main>
  );
}

export function CrashScreen() {
  return (
    <main className={SCREEN_CLASS}>
      <ErrorMessage onRetry={reload} />
    </main>
  );
}
