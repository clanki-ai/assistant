import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { appsQuery } from "@clanki/client/data/apps";
import type { SavedApp } from "@clanki/client/message-items";
import { useQuery } from "@clanki/client/react";
import { describeSavedApp } from "@clanki/client/saved-app";
import { AppIcon } from "#/components/apps/AppIcon.tsx";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { ActivityDot } from "./ActivityDot.tsx";

const CARD =
  "my-0.75 flex w-full items-center gap-4 rounded-2xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10 md:max-w-[90%]";

export function SavedAppCard({ app }: { app: SavedApp }) {
  // The sidebar says so when they did not load.
  const { data: apps } = useQuery(appsQuery());
  const { name, icon, status } = describeSavedApp(app, apps);
  // The list mounts a card again when it scrolls back into view, and then nothing became ready.
  const [hasSeenMaking, setHasSeenMaking] = useState(app.isMaking);
  if (app.isMaking && !hasSeenMaking) {
    setHasSeenMaking(true);
  }
  const hasBecomeReady = hasSeenMaking && !app.isMaking;
  const content = (
    <>
      <AppIcon
        icon={icon}
        size="large"
        className={hasBecomeReady ? "motion-safe:animate-pop" : undefined}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-heading text-lg font-medium wrap-anywhere">{name}</span>
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          {app.isMaking ? <ActivityDot isWorking /> : null}
          {status}
        </span>
      </span>
    </>
  );
  return app.isMaking ? (
    <div role="status" className={CARD}>
      {content}
    </div>
  ) : (
    <Link
      to="/apps/$slug"
      params={{ slug: app.slug }}
      className={cn(CARD, "group no-underline hover:bg-muted")}
    >
      {content}
      <span
        className={cn(
          buttonVariants(),
          "motion-safe:group-active:scale-97",
          hasBecomeReady &&
            "animate-in delay-60 duration-360 ease-spring fill-mode-backwards fade-in-0 zoom-in-95 motion-reduce:zoom-in-100",
        )}
      >
        Open
      </span>
    </Link>
  );
}
