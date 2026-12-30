import { type ReactNode, useState } from "react";
import { Pressable, Text } from "react-native";
import Animated from "react-native-reanimated";

import { FoldArrow } from "#/components/fold-arrow.tsx";
import { fadeIn } from "#/lib/motion.ts";
import { useColors } from "#/lib/theme.ts";

export function Fold({ title, children }: { title: string; children: ReactNode }) {
  const colors = useColors();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        hitSlop={12}
        onPress={() => setIsOpen(!isOpen)}
        style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
      >
        <Text style={{ flexShrink: 1, color: colors.mutedText, fontSize: 15, lineHeight: 21 }}>
          {title}
        </Text>
        <FoldArrow isOpen={isOpen} />
      </Pressable>
      {isOpen ? (
        <Animated.View entering={fadeIn(150)} style={{ gap: 8 }}>
          {children}
        </Animated.View>
      ) : null}
    </>
  );
}
