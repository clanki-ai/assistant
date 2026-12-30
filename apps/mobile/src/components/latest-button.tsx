import { GlassView, isGlassEffectAPIAvailable } from "expo-glass-effect";
import { SymbolView } from "expo-symbols";
import { Pressable, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { TRANSITION_EASE_OUT } from "#/lib/motion.ts";
import { useColors } from "#/lib/theme.ts";

type LatestButtonProps = { isShown: boolean; bottom: number; onPress: () => void };

/** Floats over a chat that is scrolled back. Always there, so that it can turn around halfway. */
export function LatestButton({ isShown, bottom, onPress }: LatestButtonProps) {
  const colors = useColors();
  const isStill = useReducedMotion();
  // Before iOS 26 there is no glass.
  const hasGlass = isGlassEffectAPIAvailable();
  const Surface = hasGlass ? GlassView : View;
  return (
    <Animated.View
      pointerEvents={isShown ? "auto" : "none"}
      accessibilityElementsHidden={!isShown}
      style={{
        position: "absolute",
        bottom,
        alignSelf: "center",
        opacity: isShown ? 1 : 0,
        transform: [{ translateY: isShown || isStill ? 0 : 8 }],
        transitionProperty: ["opacity", "transform"],
        transitionDuration: isShown ? 150 : 120,
        transitionTimingFunction: TRANSITION_EASE_OUT,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go to the latest message"
        onPress={onPress}
      >
        <Surface
          {...(hasGlass ? { isInteractive: true } : {})}
          style={{
            width: 44,
            height: 44,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 22,
            borderWidth: hasGlass ? 0 : 1,
            borderColor: colors.border,
            backgroundColor: hasGlass ? undefined : colors.card,
          }}
        >
          <SymbolView name="arrow.down" size={17} weight="medium" tintColor={colors.text} />
        </Surface>
      </Pressable>
    </Animated.View>
  );
}
