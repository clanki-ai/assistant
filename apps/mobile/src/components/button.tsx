import { Pressable, Text } from "react-native";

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
  // A pale orange or red would look like a mistake, and its text could not be read.
  const [backgroundColor, color] = isDisabled
    ? [colors.card, colors.mutedText]
    : isDestructive
      ? [colors.error, colors.background]
      : isPrimary
        ? [colors.primary, colors.primaryText]
        : [colors.control, colors.text];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: isSmall ? 44 : 50,
        paddingVertical: 8,
        paddingHorizontal: 20,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 25,
        borderCurve: "continuous",
        borderWidth: isDisabled && !isPlain ? 1 : 0,
        borderColor: colors.border,
        backgroundColor: isPlain ? undefined : backgroundColor,
        opacity: pressed ? 0.7 : 1,
      })}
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
    </Pressable>
  );
}
