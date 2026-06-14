import { Link, useRouteContext } from "@tanstack/react-router";
import { ChevronLeft, Menu } from "lucide-react";
import { useState } from "react";

import ThemeToggle from "#/components/ThemeToggle.tsx";
import UserMenu from "#/components/UserMenu.tsx";
import { routeAuthContextSchema, type RouteAuthUser } from "#/lib/auth/schemas.ts";
import { Button, buttonVariants } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

export type AppNavItem = {
  to: string;
  label: string;
  params?: Record<string, string>;
};

export const APP_NAV: AppNavItem[] = [
  { to: "/", label: "Chat" },
  { to: "/entities", label: "Entities" },
  { to: "/integrations", label: "Integrations" },
];

type AppHeaderProps = {
  backTo?: {
    to: string;
    params?: Record<string, string>;
    label?: string;
  };
  nav?: AppNavItem[];
  actions?: React.ReactNode;
};

function NavLinks({
  nav,
  onNavigate,
  stacked = false,
}: {
  nav: AppNavItem[];
  onNavigate?: () => void;
  stacked?: boolean;
}) {
  return (
    <nav className={cn("flex gap-1", stacked ? "flex-col" : "items-center")}>
      {nav.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          params={item.params}
          onClick={onNavigate}
          className={cn(
            "rounded-lg font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
            stacked ? "px-3 py-2.5 text-sm" : "px-2.5 py-1.5 text-xs",
          )}
          activeProps={{
            className: "bg-muted text-foreground",
          }}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

function readRouteAuthUser(context: unknown): RouteAuthUser | undefined {
  const result = routeAuthContextSchema.safeParse(context);
  return result.success ? result.data.user : undefined;
}

export default function AppHeader({ backTo, nav = APP_NAV, actions }: AppHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const routeUser = readRouteAuthUser(useRouteContext({ strict: false }));

  return (
    <header className="sticky top-0 z-10 flex shrink-0 items-center gap-2 border-b border-border bg-background/90 px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-sm">
      {backTo ? (
        <Link
          to={backTo.to}
          params={backTo.params}
          aria-label={backTo.label ?? "Go back"}
          className={buttonVariants({ variant: "ghost", size: "icon" })}
        >
          <ChevronLeft className="size-5" aria-hidden />
        </Link>
      ) : null}

      <div className="ml-auto hidden shrink-0 items-center gap-1 md:flex">
        <NavLinks nav={nav} />
        {actions}
        <ThemeToggle />
        <UserMenu user={routeUser} />
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1 md:hidden">
        {actions}
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger render={<Button variant="ghost" size="icon" aria-label="Open menu" />}>
            <Menu className="size-5" aria-hidden />
          </SheetTrigger>
          <SheetContent side="right" className="w-[min(100vw-2rem,18rem)]">
            <SheetHeader>
              <SheetTitle>Menu</SheetTitle>
            </SheetHeader>
            <div className="flex flex-col gap-4 px-4 pb-6">
              <NavLinks nav={nav} stacked onNavigate={() => setMenuOpen(false)} />
              <Separator />
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted-foreground">Theme</span>
                <ThemeToggle />
              </div>
              <Separator />
              <UserMenu showSignOutLabel user={routeUser} />
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}
