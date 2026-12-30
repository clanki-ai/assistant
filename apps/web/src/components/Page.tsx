import { Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

export function PageBar({ children }: { children?: React.ReactNode }) {
  return (
    <div className="sticky top-0 z-10 shrink-0 bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur-sm">
      <div className="flex h-[max(3rem,var(--title-bar-height))] items-center gap-1 pr-3 pl-[max(0.75rem,var(--page-bar-start,0px))] transition-[padding] duration-200 ease-linear pointer-coarse:pr-1 pointer-coarse:pl-[max(0.25rem,var(--page-bar-start,0px))] [&_:is(a,button)]:window-no-drag">
        <SidebarTrigger />
        {children}
      </div>
    </div>
  );
}

type PageProps = {
  backTo?:
    | {
        to: string;
        params?: Record<string, string>;
        /** The name of that page. */
        label: string;
      }
    | undefined;
  /** Buttons for the whole page, on the right of the bar, which stays in view. */
  actions?: React.ReactNode;
  /** Next to the whole page, on the right. */
  aside?: React.ReactNode;
  children: React.ReactNode;
};

export function Page({ backTo, actions, aside, children }: PageProps) {
  return (
    <div className="flex flex-1">
      <div className="min-w-0 flex-1">
        <PageBar>
          {backTo ? (
            <Link
              to={backTo.to}
              params={backTo.params ?? {}}
              aria-label={`Back to ${backTo.label}`}
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "min-w-0 shrink pl-1.5 text-muted-foreground",
              )}
            >
              <ChevronLeft aria-hidden />
              <span className="truncate">{backTo.label}</span>
            </Link>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-1">{actions}</div>
        </PageBar>
        <div className="mx-auto w-full max-w-4xl px-4 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </div>
      {aside}
    </div>
  );
}

export function PageTitle({ children }: { children: React.ReactNode }) {
  return (
    <h1 className="font-heading text-2xl font-semibold tracking-tight wrap-anywhere">{children}</h1>
  );
}
