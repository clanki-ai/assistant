import * as Schema from "effect/Schema";
import { Bot, Palette, PlugZap, UserRound } from "lucide-react";

import { AccountSection } from "#/components/settings/AccountSection.tsx";
import { AppearanceSection } from "#/components/settings/AppearanceSection.tsx";
import { IntegrationsSection } from "#/components/settings/IntegrationsSection.tsx";
import { ProvidersSection } from "#/components/settings/ProvidersSection.tsx";

/** The sections of the settings dialog. Each `id` is also its `?settings=` value in the address. */
export const SETTINGS_SECTIONS = [
  { id: "account", label: "Account", icon: UserRound, component: AccountSection },
  { id: "appearance", label: "Appearance", icon: Palette, component: AppearanceSection },
  { id: "providers", label: "Providers", icon: Bot, component: ProvidersSection },
  { id: "integrations", label: "Integrations", icon: PlugZap, component: IntegrationsSection },
] as const;

type SettingsSearch = { settings?: (typeof SETTINGS_SECTIONS)[number]["id"] };

const isSection = Schema.is(Schema.Literals(SETTINGS_SECTIONS.map(({ id }) => id)));

/** Anyone can write anything in an address. What is not a section opens none. */
export function parseSettingsSearch({ settings }: Record<string, unknown>): SettingsSearch {
  return isSection(settings) ? { settings } : {};
}
