import { SymbolView } from "expo-symbols";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { TRANSITION_EASE_OUT } from "#/lib/motion.ts";
import { useColors } from "#/lib/theme.ts";

/** Points down, and up while what is below it is open. */
export function FoldArrow({ isOpen }: { isOpen: boolean }) {
  return (
    <Animated.View
      accessibilityElementsHidden
      style={{
        transform: [{ rotate: isOpen ? "180deg" : "0deg" }],
        transitionProperty: "transform",
        transitionDuration: useReducedMotion() ? 0 : 150,
        transitionTimingFunction: TRANSITION_EASE_OUT,
      }}
    >
      <SymbolView
        name="chevron.down"
        size={11}
        weight="semibold"
        tintColor={useColors().mutedText}
      />
    </Animated.View>
  );
}
