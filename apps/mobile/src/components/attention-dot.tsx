import { View } from "react-native";

import { useColors } from "#/lib/theme.ts";

/** Stands still, because nothing is going on. The row that has it says what it means. */
export function AttentionDot() {
  return (
    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: useColors().primary }} />
  );
}
