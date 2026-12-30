import type { ReactElement } from "react";
import { useWindowDimensions, View } from "react-native";

/** Side by side, or with large text the main one above the other. */
export function ButtonPair({ main, other }: { main: ReactElement; other: ReactElement }) {
  const isStacked = useWindowDimensions().fontScale > 1.3;
  return isStacked ? (
    <View style={{ gap: 12 }}>
      {main}
      {other}
    </View>
  ) : (
    <View style={{ flexDirection: "row", gap: 12 }}>
      <View style={{ flex: 1 }}>{other}</View>
      <View style={{ flex: 1 }}>{main}</View>
    </View>
  );
}
