import { Pressable, Text } from "react-native";

import { useColors } from "#/lib/theme.ts";

type ButtonProps = {
  label: string;
  onPress: () => void;
  isDisabled?: boolean;
  /** The one that most people need. */
  isPrimary?: boolean;
};

export function Button({ label, onPress, isDisabled = false, isPrimary = false }: ButtonProps) {
  const colors = useColors();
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
        backgroundColor: isPrimary ? colors.primary : colors.card,
        opacity: isDisabled ? 0.5 : pressed ? 0.7 : 1,
      })}
    >
      <Text
        style={{
          color: isPrimary ? colors.primaryText : colors.text,
          fontSize: 17,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
