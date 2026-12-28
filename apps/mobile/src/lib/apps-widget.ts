import { createWidget } from "expo-widgets";
import { useEffect } from "react";

import { appsQuery } from "@clanki/client/data/apps";
import { APP_COLOR_VALUES } from "@clanki/contracts/apps/icon";
import type { AppSummary } from "@clanki/contracts/apps/types";
import {
  AppsWidget,
  type AppsWidgetConfiguration,
  type AppsWidgetProps,
} from "#/components/apps-widget.tsx";
import { getAppLink } from "#/lib/app-link.ts";
import { APP_SYMBOLS } from "#/lib/app-symbols.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

/** Has the name of the widget in `app.config.ts`, and its parameters. */
const widget = createWidget<AppsWidgetProps, AppsWidgetConfiguration>("AppsWidget", AppsWidget, {
  apps: [],
});
const PLACES = ["app1", "app2", "app3", "app4", "app5", "app6", "app7", "app8"] as const;
/** No app has this name, because it has a capital. */
const AUTOMATIC = { name: "Automatic", value: "Automatic" };

function showApps(apps: readonly AppSummary[]): void {
  const options = [AUTOMATIC, ...apps.map(({ slug, name }) => ({ name, value: slug }))];
  for (const place of PLACES) {
    widget.setConfigurationParameterEnum(place, options);
  }
  widget.updateSnapshot({
    apps: apps.map(({ slug, name, icon: { symbol, color } }) => ({
      slug,
      name,
      link: getAppLink(slug),
      symbol: APP_SYMBOLS[symbol],
      color: APP_COLOR_VALUES[color],
    })),
  });
}

/** The names of the apps are data of the owner, which must not stay on the Home Screen. */
export const clearAppsWidget = () => showApps([]);

/** iOS keeps what the widget shows, and what the owner can choose, outside of the app. */
export function useAppsWidget(): void {
  const { data: apps } = useScreenQuery(appsQuery());
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- the widget is outside of React
  useEffect(() => {
    if (apps) {
      showApps(apps);
    }
  }, [apps]);
}
