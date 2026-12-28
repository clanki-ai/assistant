import { SymbolView } from "expo-symbols";
import { type ReactNode, useState } from "react";
import { Pressable, Text } from "react-native";

import { useColors } from "#/lib/theme.ts";

/** Shows only the title until the user opens it. */
export function Fold({
  title,
  label,
  children,
}: {
  title: ReactNode;
  /** What VoiceOver reads, for a title that is more than text. */
  label?: string;
  children: ReactNode;
}) {
  const colors = useColors();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: isOpen }}
        hitSlop={12}
        onPress={() => setIsOpen(!isOpen)}
        style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
      >
        <Text style={{ flexShrink: 1, color: colors.mutedText, fontSize: 15, lineHeight: 21 }}>
          {title}
        </Text>
        <SymbolView
          name={isOpen ? "chevron.up" : "chevron.down"}
          size={11}
          weight="semibold"
          tintColor={colors.mutedText}
        />
      </Pressable>
      {isOpen ? children : null}
    </>
  );
}
