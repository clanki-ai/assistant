import { LogOut } from "lucide-react";
import { useRouter } from "@tanstack/react-router";

import { authClient } from "#/lib/auth-client.ts";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type UserMenuProps = {
  showSignOutLabel?: boolean;
};

export default function UserMenu({ showSignOutLabel = false }: UserMenuProps) {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();

  if (isPending) {
    return <span className="size-9 shrink-0" aria-hidden />;
  }

  if (!session) {
    return null;
  }

  const handleSignOut = async () => {
    await authClient.signOut();
    await router.invalidate();
    await router.navigate({ to: "/login" });
  };

  const initials = session.user.name?.charAt(0)?.toUpperCase() ?? "?";

  return (
    <div className={cn("flex items-center gap-2", showSignOutLabel && "w-full justify-between")}>
      <div className="flex min-w-0 items-center gap-2">
        <Avatar size="sm">
          {session.user.image ? <AvatarImage src={session.user.image} alt="" /> : null}
          <AvatarFallback>{initials}</AvatarFallback>
        </Avatar>
        {showSignOutLabel ? (
          <div className="min-w-0">
            <p className="m-0 truncate text-sm font-medium">{session.user.name ?? "Account"}</p>
            <p className="m-0 truncate text-xs text-muted-foreground">{session.user.email}</p>
          </div>
        ) : null}
      </div>

      <Button
        type="button"
        variant={showSignOutLabel ? "outline" : "ghost"}
        size={showSignOutLabel ? "sm" : "icon"}
        onClick={() => {
          void handleSignOut();
        }}
        aria-label="Sign out"
        title={`Sign out (${session.user.email})`}
      >
        <LogOut className="size-4" aria-hidden />
        {showSignOutLabel ? "Sign out" : null}
      </Button>
    </div>
  );
}
