import { type AppIcon, PLAIN_ICON } from "@clanki/contracts/apps/icon";
import type { AppSummary } from "@clanki/contracts/apps/types";
import { toReadableName } from "@clanki/contracts/names";

import type { SavedApp } from "./message-items.ts";

/** What the card of an app in the chat shows. */
export function describeSavedApp(
  { slug, icon, isNew, isMaking }: SavedApp,
  /** Undefined until they are loaded. */
  apps: readonly AppSummary[] | undefined,
): { name: string; icon: AppIcon; status: string } {
  return {
    name: toReadableName(slug),
    // The icon can have changed since.
    icon: apps?.find((app) => app.slug === slug)?.icon ?? icon ?? PLAIN_ICON,
    status: isMaking
      ? `${isNew ? "Making your app" : "Updating your app"}. This can take a few minutes.`
      : isNew
        ? "New app"
        : "Updated",
  };
}
