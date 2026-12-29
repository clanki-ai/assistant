import { Text, View } from "react-native";

import { useColors } from "#/lib/theme.ts";

/** As wide as the icon of a row. */
export function LetterTile({ name }: { name: string }) {
  const colors = useColors();
  return (
    <View
      style={{
        width: 26,
        height: 26,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 7,
        borderCurve: "continuous",
        backgroundColor: colors.border,
      }}
    >
      <Text style={{ color: colors.text, fontSize: 14, fontWeight: "600" }}>
        {String.fromCodePoint(name.codePointAt(0) ?? 63).toUpperCase()}
      </Text>
    </View>
  );
}
