import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { useColors } from "#/lib/theme.ts";

/** Keeps a full stop after the chip on the same line. */
const WORD_JOINER = "\u2060";

/**
 * Goes inside a text, for the name of a table or row, wherever it mentions the user's data.
 * VoiceOver skips it there, so the text around it needs an `accessibilityLabel`.
 */
export function DataChipText({ children }: { children: ReactNode }) {
  const colors = useColors();
  return (
    <>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          marginHorizontal: 2,
          paddingHorizontal: 6,
          borderRadius: 6,
          borderCurve: "continuous",
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.background,
          // A text puts the bottom of a view on its baseline.
          transform: [{ translateY: 2 }],
        }}
      >
        <SymbolView name="cylinder.split.1x2" size={12} tintColor={colors.link} />
        <Text
          style={{
            flexShrink: 1,
            color: colors.text,
            fontSize: 14,
            lineHeight: 17,
            fontWeight: "500",
          }}
        >
          {children}
        </Text>
      </View>
      {WORD_JOINER}
    </>
  );
}
