import { Pressable, Text } from "react-native";

import { useColors } from "#/lib/theme.ts";

type ButtonProps = {
  label: string;
  onPress: () => void;
  isDisabled?: boolean;
  isPrimary?: boolean;
  isDestructive?: boolean;
};

export function Button({
  label,
  onPress,
  isDisabled = false,
  isPrimary = false,
  isDestructive = false,
}: ButtonProps) {
  const colors = useColors();
  const [backgroundColor, color] = isDestructive
    ? [colors.error, colors.background]
    : isPrimary
      ? [colors.primary, colors.primaryText]
      : [colors.card, colors.text];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 50,
        paddingHorizontal: 20,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 14,
        borderCurve: "continuous",
        backgroundColor,
        opacity: isDisabled ? 0.5 : pressed ? 0.7 : 1,
      })}
    >
      <Text
        style={{
          color,
          fontSize: 17,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
