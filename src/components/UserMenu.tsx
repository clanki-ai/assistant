import { LogOut } from "lucide-react";
import { useRouter } from "@tanstack/react-router";

import { ThemeMenuItems } from "#/components/ThemeToggle.tsx";
import { authClient } from "#/lib/auth-client.ts";
import { clearClientAuthHint } from "#/lib/hint-cookies.ts";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type SessionUser = {
  name: string;
  email: string;
  image?: string | null;
};

type UserMenuProps = {
  user?: SessionUser;
};

export default function UserMenu({ user: routeUser }: UserMenuProps) {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const user = session?.user ?? routeUser;

  if (!user) {
    if (isPending) {
      return <span className="size-9 shrink-0" aria-hidden data-testid="user-menu-pending" />;
    }
    return null;
  }

  const handleSignOut = async () => {
    clearClientAuthHint();
    await authClient.signOut();
    await router.invalidate();
    await router.navigate({ to: "/login" });
  };

  const initials = user.name.charAt(0).toUpperCase() || "?";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full"
            aria-label={`Account menu for ${user.name || user.email}`}
          />
        }
        data-testid="user-menu"
        data-session-resolved={session ? "true" : "false"}
      >
        <Avatar size="sm">
          {user.image ? <AvatarImage src={user.image} alt="" /> : null}
          <AvatarFallback>{initials}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="font-normal">
            <div className="flex flex-col gap-0.5">
              <p className="m-0 text-sm font-medium">{user.name || "Account"}</p>
              <p className="m-0 truncate text-xs text-muted-foreground">{user.email}</p>
            </div>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <ThemeMenuItems />
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            void handleSignOut();
          }}
        >
          <LogOut aria-hidden />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
