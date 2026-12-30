import { SymbolView } from "expo-symbols";
import { View } from "react-native";

import { APP_COLOR_VALUES, type AppIcon as AppIconValue } from "@clanki/contracts/apps/icon";
import { APP_SYMBOLS } from "#/lib/app-symbols.ts";

export function AppIcon({
  icon: { symbol, color },
  isLarge = false,
}: {
  icon: AppIconValue;
  isLarge?: boolean;
}) {
  const size = isLarge ? 56 : 36;
  return (
    <View
      accessible={false}
      style={{
        width: size,
        height: size,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: isLarge ? 16 : 10,
        borderCurve: "continuous",
        backgroundColor: APP_COLOR_VALUES[color],
      }}
    >
      <SymbolView name={APP_SYMBOLS[symbol]} size={isLarge ? 30 : 20} tintColor="#ffffff" />
    </View>
  );
}
