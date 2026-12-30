import type { ReactNode } from "react";
import { Text } from "react-native";

import { useColors } from "#/lib/theme.ts";

export function BodyText({
  children,
  isMuted = false,
  isCentered = false,
}: {
  children: ReactNode;
  isMuted?: boolean;
  isCentered?: boolean;
}) {
  const colors = useColors();
  return (
    <Text
      selectable
      style={{
        color: isMuted ? colors.mutedText : colors.text,
        fontSize: 17,
        lineHeight: 24,
        textAlign: isCentered ? "center" : "auto",
      }}
    >
      {children}
    </Text>
  );
}
