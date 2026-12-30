import { Text } from "react-native";

import { useColors } from "#/lib/theme.ts";

/** Below the mark, on a screen that has nothing else yet. */
export function HeadlineText({ children }: { children: string }) {
  return (
    <Text
      accessibilityRole="header"
      style={{ color: useColors().text, fontSize: 26, fontWeight: "700", textAlign: "center" }}
    >
      {children}
    </Text>
  );
}
