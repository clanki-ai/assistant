import { SymbolView } from "expo-symbols";
import { Text, View } from "react-native";

import { useColors } from "#/lib/theme.ts";

type FileChipProps = {
  name: string;
  /** Next to the thumbnails of photos to send, with room for a button to remove it. */
  isPending?: boolean;
};

export function FileChip({ name, isPending = false }: FileChipProps) {
  const colors = useColors();
  return (
    <View
      style={{
        minHeight: isPending ? 72 : 44,
        maxWidth: 260,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingLeft: 14,
        paddingRight: isPending ? 32 : 14,
        paddingVertical: 8,
        borderRadius: 14,
        borderCurve: "continuous",
        backgroundColor: colors.control,
      }}
    >
      <SymbolView name="doc.text" size={18} tintColor={colors.mutedText} />
      <Text
        numberOfLines={2}
        ellipsizeMode="middle"
        maxFontSizeMultiplier={1.5}
        style={{ flexShrink: 1, color: colors.text, fontSize: 15 }}
      >
        {name}
      </Text>
    </View>
  );
}
