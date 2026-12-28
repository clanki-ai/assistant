import { SymbolView } from "expo-symbols";
import { View } from "react-native";

import { APP_COLOR_VALUES, type AppIcon as AppIconValue } from "@clanki/contracts/apps/icon";
import { APP_SYMBOLS } from "#/lib/app-symbols.ts";

export function AppIcon({ icon: { symbol, color } }: { icon: AppIconValue }) {
  return (
    <View
      accessible={false}
      style={{
        width: 36,
        height: 36,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 10,
        borderCurve: "continuous",
        backgroundColor: APP_COLOR_VALUES[color],
      }}
    >
      <SymbolView name={APP_SYMBOLS[symbol]} size={20} tintColor="#ffffff" />
    </View>
  );
}
