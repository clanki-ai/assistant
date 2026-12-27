import type { ImageRequireSource } from "react-native";

import claude from "../../assets/providers/claude.png";
import grok from "../../assets/providers/grok.png";

type ProviderIcon = { source: ImageRequireSource; hasOwnColor: boolean };

/** By the name of the provider. */
export const PROVIDER_ICONS: Partial<Record<string, ProviderIcon>> = {
  claude: { source: claude, hasOwnColor: true },
  grok: { source: grok, hasOwnColor: false },
};
