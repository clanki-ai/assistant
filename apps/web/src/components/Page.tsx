import { Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { SidebarTrigger } from "@/components/ui/sidebar";

/** The top row of the main area. It holds the button that shows and hides the sidebar. */
export function PageBar({ children }: { children?: React.ReactNode }) {
  return (
    <div className="sticky top-0 z-10 shrink-0 bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur-sm">
      <div className="flex h-12 items-center gap-1 px-3 pointer-coarse:px-1">
        <SidebarTrigger />
        {children}
      </div>
    </div>
  );
}

type PageProps = {
  backTo?: {
    to: string;
    params?: Record<string, string>;
    label?: string;
  };
  children: React.ReactNode;
};

export function Page({ backTo, children }: PageProps) {
  return (
    <>
      <PageBar>
        {backTo ? (
          <Link
            to={backTo.to}
            params={backTo.params}
            aria-label={backTo.label ?? "Go back"}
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
