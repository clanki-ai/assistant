import { getRouteApi, useRouter } from "@tanstack/react-router";
import { LogOut } from "lucide-react";

import { authClient } from "#/lib/auth-client.ts";

const authenticatedRoute = getRouteApi("/_authenticated");

export default function UserMenu() {
  const router = useRouter();
  const { user } = authenticatedRoute.useRouteContext();

  const handleSignOut = async () => {
    await authClient.signOut();
    await router.invalidate();
    await router.navigate({ to: "/login" });
  };

  return (
    <div className="flex items-center gap-1">
      {user.image ? (
        <img
          src={user.image}
          alt=""
          className="size-8 rounded-full border border-[var(--line)] object-cover"
        />
      ) : (
        <span
          aria-hidden
          className="flex size-8 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-xs font-semibold text-[var(--sea-ink)]"
        >
          {user.name.charAt(0).toUpperCase() || "?"}
        </span>
      )}

      <button
        type="button"
        onClick={() => {
          void handleSignOut();
        }}
        aria-label="Sign out"
        title={`Sign out (${user.email})`}
        className="flex size-8 items-center justify-center rounded-lg text-[var(--sea-ink-soft)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--sea-ink)]"
      >
        <LogOut className="size-4" aria-hidden />
      </button>
    </div>
  );
}
