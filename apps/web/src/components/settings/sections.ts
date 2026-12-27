import * as Schema from "effect/Schema";
import { Bot, Info, NotebookText, Palette, PlugZap, UserRound } from "lucide-react";

import { AboutSection } from "#/components/settings/AboutSection.tsx";
import { AccountSection } from "#/components/settings/AccountSection.tsx";
import { AppearanceSection } from "#/components/settings/AppearanceSection.tsx";
import { IntegrationsSection } from "#/components/settings/IntegrationsSection.tsx";
import { NotesSection } from "#/components/settings/NotesSection.tsx";
import { ProvidersSection } from "#/components/settings/ProvidersSection.tsx";

type Section = {
  id: string;
  label: string;
  icon: typeof Info;
  component: () => React.ReactNode;
  /** Not in a browser, nor while the window shows the server of another computer. */
  isDesktopOnly?: true;
};

const SETTINGS_SECTIONS = [
  { id: "account", label: "Account", icon: UserRound, component: AccountSection },
  { id: "appearance", label: "Appearance", icon: Palette, component: AppearanceSection },
  { id: "providers", label: "Providers", icon: Bot, component: ProvidersSection },
  { id: "integrations", label: "Integrations", icon: PlugZap, component: IntegrationsSection },
  { id: "notes", label: "Notes", icon: NotebookText, component: NotesSection },
  { id: "about", label: "About", icon: Info, component: AboutSection, isDesktopOnly: true },
] as const satisfies Section[];

export const getSettingsSections = (isDesktop: boolean) =>
  SETTINGS_SECTIONS.filter((section) => isDesktop || !("isDesktopOnly" in section));

type SettingsSearch = { settings?: (typeof SETTINGS_SECTIONS)[number]["id"] };

const isSection = Schema.is(Schema.Literals(SETTINGS_SECTIONS.map(({ id }) => id)));

export function parseSettingsSearch({ settings }: Record<string, unknown>): SettingsSearch {
  return isSection(settings) ? { settings } : {};
}
