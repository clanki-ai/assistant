import { Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { SidebarTrigger } from "@/components/ui/sidebar";

/** The top row of the main area. It holds the button that shows and hides the sidebar. */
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
        label: string;
      }
    | undefined;
  children: React.ReactNode;
};

export function Page({ backTo, children }: PageProps) {
  return (
    <>
      <PageBar>
        {backTo ? (
          <Link
            to={backTo.to}
            params={backTo.params ?? {}}
            aria-label={backTo.label}
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
          >
            <ChevronLeft aria-hidden />
          </Link>
        ) : null}
      </PageBar>
      <div className="mx-auto w-full max-w-4xl px-4 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {children}
      </div>
    </>
  );
}
