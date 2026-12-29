import * as Schema from "effect/Schema";
import { File, Paths } from "expo-file-system";
import { Appearance } from "react-native";

import { parseOrNull } from "@clanki/contracts/parse";

const themeModeSchema = Schema.Literals(["light", "dark", "auto"]);
export type ThemeMode = typeof themeModeSchema.Type;

const file = new File(Paths.document, "theme");

export const getThemeMode = (): ThemeMode =>
  (file.exists ? parseOrNull(themeModeSchema, file.textSync()) : null) ?? "auto";

export function setThemeMode(mode: ThemeMode): void {
  file.writeSync(mode);
  Appearance.setColorScheme(mode);
}

export const applyThemeMode = () => Appearance.setColorScheme(getThemeMode());
