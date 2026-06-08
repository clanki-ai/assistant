import { useRouter } from "@tanstack/react-router";
import { LogOut } from "lucide-react";

import { logout } from "#/lib/auth/auth.functions.ts";

import type { AuthUser } from "#/lib/auth/types.ts";

type UserMenuProps = {
  user: AuthUser;
};

export default function UserMenu({ user }: UserMenuProps) {
  const router = useRouter();

  const handleLogout = async () => {
    await logout();
    await router.invalidate();
    await router.navigate({ to: "/login", search: { redirect: "/" } });
  };

  const initials = (user.name ?? user.email).slice(0, 1).toUpperCase();

  return (
    <div className="flex items-center gap-2">
      {user.avatarUrl ? (
        <img
          src={user.avatarUrl}
          alt=""
          className="size-7 rounded-full border border-[var(--line)] object-cover"
        />
      ) : (
        <span className="flex size-7 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-xs font-semibold text-[var(--sea-ink)]">
          {initials}
        </span>
      )}

      <button
        type="button"
        onClick={handleLogout}
        aria-label="Sign out"
        title={`Sign out (${user.email})`}
        className="flex size-8 items-center justify-center rounded-lg text-[var(--sea-ink-soft)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--sea-ink)]"
      >
        <LogOut className="size-4" aria-hidden />
      </button>
    </div>
  );
}
