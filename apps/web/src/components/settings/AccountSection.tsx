import { getRouteApi } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { useState } from "react";

import { formatEntityDate } from "#/lib/entities/display.ts";
import { signOut } from "#/lib/session-client.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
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

export default function AccountSection() {
  const { session } = route.useRouteContext();
  const [error, setError] = useState<string | null>(null);

  const handleSignOut = async (options?: { everywhere: boolean }) => {
    try {
      await signOut(options);
      // Also forgets the data that was loaded.
      window.location.assign("/connect");
    } catch {
      setError("Could not sign out. Try again.");
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        What you are using now. Other browsers may have access too.
      </p>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <ItemGroup>
        <Item variant="outline" role="listitem">
          <ItemContent>
            <ItemTitle>{session.kind === "desktop" ? "Desktop app" : "This browser"}</ItemTitle>
            <ItemDescription>Since {formatEntityDate(session.createdAt)}</ItemDescription>
          </ItemContent>
          {/* The desktop app would open a new session at once. */}
          {session.kind === "browser" ? (
            <ItemActions>
              <Button variant="outline" size="sm" onClick={() => void handleSignOut()}>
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
          onClick={() => void handleSignOut({ everywhere: true })}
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
