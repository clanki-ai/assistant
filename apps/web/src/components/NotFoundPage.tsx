import { Link } from "@tanstack/react-router";

import { ThemeToggle } from "#/components/ThemeToggle.tsx";
import { buttonVariants } from "@/components/ui/button";

export function NotFoundPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-background" data-testid="not-found-page">
      <header className="flex items-center justify-end px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] [&_button]:window-no-drag">
        <ThemeToggle />
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center">
        <p className="m-0 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          404
        </p>
        <h1 className="m-0 font-heading text-3xl">Page not found</h1>
        <p className="m-0 max-w-md text-sm text-muted-foreground">
          There is nothing at this address.
        </p>
        <Link to="/" className={buttonVariants()}>
          Go to chat
        </Link>
      </main>
    </div>
  );
}
