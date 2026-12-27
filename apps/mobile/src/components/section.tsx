import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { useColors } from "#/lib/theme.ts";

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <Text
        accessibilityRole="header"
        style={{ color: useColors().text, fontSize: 20, lineHeight: 26, fontWeight: "600" }}
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

export function RowGroup({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        gap: 1,
        borderRadius: 14,
        borderCurve: "continuous",
        overflow: "hidden",
        backgroundColor: useColors().border,
      }}
    >
      {children}
    </View>
  );
}

export function RowText({ title, detail }: { title: string; detail?: string | undefined }) {
  const colors = useColors();
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ color: colors.text, fontSize: 17 }}>{title}</Text>
      {detail ? <Text style={{ color: colors.mutedText, fontSize: 15 }}>{detail}</Text> : null}
    </View>
  );
}
