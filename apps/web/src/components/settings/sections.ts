import * as Schema from "effect/Schema";
import { Bot, Info, NotebookText, Palette, PlugZap, UserRound, UsersRound } from "lucide-react";

import { AboutSection } from "#/components/settings/AboutSection.tsx";
import { AccountSection } from "#/components/settings/AccountSection.tsx";
import { AppearanceSection } from "#/components/settings/AppearanceSection.tsx";
import { IntegrationsSection } from "#/components/settings/IntegrationsSection.tsx";
import { NotesSection } from "#/components/settings/NotesSection.tsx";
import { ProvidersSection } from "#/components/settings/ProvidersSection.tsx";
import { SharingSection } from "#/components/settings/SharingSection.tsx";

export const SETTINGS_SECTIONS = [
  { id: "account", label: "Account", icon: UserRound, component: AccountSection },
  { id: "appearance", label: "Appearance", icon: Palette, component: AppearanceSection },
  { id: "providers", label: "AI", icon: Bot, component: ProvidersSection },
  {
    id: "integrations",
    label: "Connected services",
    icon: PlugZap,
    component: IntegrationsSection,
  },
  { id: "sharing", label: "Sharing", icon: UsersRound, component: SharingSection },
  { id: "notes", label: "Notes", icon: NotebookText, component: NotesSection },
  { id: "about", label: "About", icon: Info, component: AboutSection },
] as const;

type SettingsSearch = { settings?: (typeof SETTINGS_SECTIONS)[number]["id"] };

const isSection = Schema.is(Schema.Literals(SETTINGS_SECTIONS.map(({ id }) => id)));

export function parseSettingsSearch({ settings }: Record<string, unknown>): SettingsSearch {
  return isSection(settings) ? { settings } : {};
}
