import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { useColors } from "#/lib/theme.ts";

function Tile({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        width: 30,
        height: 30,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 8,
        borderCurve: "continuous",
        backgroundColor: useColors().control,
      }}
    >
      {children}
    </View>
  );
}

export function TableTile({ name }: { name: string }) {
  return (
    <Tile>
      <Text
        maxFontSizeMultiplier={1.2}
        style={{ color: useColors().mutedText, fontSize: 16, fontWeight: "600" }}
      >
        {String.fromCodePoint(name.codePointAt(0) ?? 63).toUpperCase()}
      </Text>
    </Tile>
  );
}

export function SymbolTile({ symbol }: { symbol: SymbolViewProps["name"] }) {
  return (
    <Tile>
      <SymbolView name={symbol} size={17} tintColor={useColors().mutedText} />
    </Tile>
  );
}
