import { getRouteApi, useRouter } from "@tanstack/react-router";
import { LogOut } from "lucide-react";

import { authClient } from "#/lib/auth-client.ts";
import { clearClientAuthHint } from "#/lib/hint-cookies.ts";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";

const route = getRouteApi("/_authenticated");

export default function AccountSection() {
  const { user } = route.useRouteContext();
  const router = useRouter();

  const handleSignOut = async () => {
    clearClientAuthHint();
    await authClient.signOut();
    await router.invalidate();
    await router.navigate({ to: "/login" });
  };

  return (
    <Item variant="outline">
      <ItemContent>
        <ItemTitle>Email</ItemTitle>
        <ItemDescription>{user.email}</ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button variant="outline" size="sm" onClick={() => void handleSignOut()}>
          <LogOut aria-hidden />
          Sign out
        </Button>
      </ItemActions>
    </Item>
  );
}
