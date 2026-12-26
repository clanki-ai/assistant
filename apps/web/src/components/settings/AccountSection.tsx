import { useMutation } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { LogOut } from "lucide-react";

import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { signOut } from "#/lib/session-client.ts";
import { Button } from "@/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";

const route = getRouteApi("/_authenticated");

export function AccountSection() {
  const { session } = route.useRouteContext();
  const leave = useMutation({
    mutationFn: signOut,
    // Also forgets the data that was loaded.
    onSuccess: () => window.location.assign("/connect"),
  });

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        What you are using now. Other browsers may have access too.
      </p>
      <ErrorAlert title="Could not sign out" error={leave.error} />
      <ItemGroup>
        <Item variant="outline" role="listitem">
          <ItemContent>
            <ItemTitle>{session.kind === "desktop" ? "Desktop app" : "This browser"}</ItemTitle>
            <ItemDescription>Since {formatEntityDate(session.createdAt)}</ItemDescription>
          </ItemContent>
          {/* The desktop app would open a new session at once. */}
          {session.kind === "browser" ? (
            <ItemActions>
              <Button
                variant="outline"
                size="sm"
                disabled={leave.isPending}
                onClick={() => leave.mutate({})}
              >
                <LogOut aria-hidden />
                Sign out
              </Button>
            </ItemActions>
          ) : null}
        </Item>
      </ItemGroup>
      <div className="space-y-2">
        <Button
          variant="outline"
          size="sm"
          disabled={leave.isPending}
          onClick={() => leave.mutate({ everywhere: true })}
        >
          <LogOut aria-hidden />
          Sign out everywhere
        </Button>
        <p className="text-sm text-muted-foreground">
          Every browser then needs a new link. The desktop app on the computer that runs Clanki
          opens again by itself.
        </p>
      </div>
    </div>
  );
}
