import { Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";

import ThemeToggle from "#/components/ThemeToggle.tsx";
import UserMenu from "#/components/UserMenu.tsx";

type ExploreShellProps = {
  title: string;
  backTo?: {
    to: string;
    params?: Record<string, string>;
    label?: string;
  };
  children: React.ReactNode;
};

export default function ExploreShell({ title, backTo, children }: ExploreShellProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-base)]">
      <header className="sticky top-0 z-10 flex shrink-0 items-center gap-2 border-b border-[var(--line)] bg-[color-mix(in_oklab,var(--bg-base)_92%,transparent)] px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-sm">
        {backTo ? (
          <Link
            to={backTo.to}
            params={backTo.params}
            aria-label={backTo.label ?? "Go back"}
            className="flex size-10 shrink-0 items-center justify-center rounded-xl text-[var(--sea-ink-soft)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--sea-ink)]"
          >
            <ChevronLeft className="size-5" aria-hidden />
          </Link>
        ) : (
          <span className="size-10 shrink-0" aria-hidden />
        )}

        <div className="min-w-0 flex-1">
          <p className="m-0 truncate text-sm font-semibold tracking-tight text-[var(--sea-ink)]">
            {title}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Link
            to="/"
            className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--sea-ink-soft)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--sea-ink)]"
          >
            Chat
          </Link>
          <Link
            to="/integrations"
            className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--sea-ink-soft)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--sea-ink)]"
          >
            Integrations
          </Link>
          <ThemeToggle />
          <UserMenu />
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-4 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto w-full max-w-2xl">{children}</div>
      </main>
    </div>
  );
}
