import { Pressable, Text } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { TRANSITION_EASE_OUT } from "#/lib/motion.ts";
import { useColors } from "#/lib/theme.ts";

type ButtonProps = {
  label: string;
  onPress: () => void;
  isDisabled?: boolean;
  isPrimary?: boolean;
  isDestructive?: boolean;
  isSmall?: boolean;
  /** Only text, for the less important one of two. */
  isPlain?: boolean;
};

export function Button({
  label,
  onPress,
  isDisabled = false,
  isPrimary = false,
  isDestructive = false,
  isSmall = false,
  isPlain = false,
}: ButtonProps) {
  const colors = useColors();
  const isStill = useReducedMotion();
  // A pale petrol or red would look like a mistake, and its text could not be read.
  const [backgroundColor, color, borderColor] = isDisabled
    ? ["transparent", colors.mutedText, colors.border]
    : isDestructive
      ? [colors.destructive, colors.destructiveText, colors.destructive]
      : isPrimary
        ? [colors.primary, colors.primaryText, colors.primary]
        : [colors.control, colors.text, colors.controlEdge];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={isDisabled}
      onPress={onPress}
    >
      {({ pressed }) => (
        <Animated.View
          style={{
            minHeight: isSmall ? 44 : 50,
            paddingVertical: 8,
            paddingHorizontal: 20,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 25,
            borderCurve: "continuous",
            borderWidth: isPlain ? 0 : 1,
            borderColor,
            backgroundColor: isPlain ? undefined : backgroundColor,
            opacity: pressed ? 0.7 : 1,
            transform: [{ scale: pressed && !isDisabled && !isStill ? 0.97 : 1 }],
            transitionProperty: "transform",
            transitionDuration: 120,
            transitionTimingFunction: TRANSITION_EASE_OUT,
          }}
        >
          <Text
            // Or large text breaks a word in two.
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{
              color,
              fontSize: isSmall ? 16 : 17,
              fontWeight: "600",
            }}
          >
            {label}
          </Text>
        </Animated.View>
      )}
    </Pressable>
  );
}
