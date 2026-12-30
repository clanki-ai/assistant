import { GlassView, isGlassEffectAPIAvailable } from "expo-glass-effect";
import { SymbolView } from "expo-symbols";
import { Pressable, View } from "react-native";

import { useColors } from "#/lib/theme.ts";

type LatestButtonProps = { bottom: number; onPress: () => void };

/** Floats over a chat that is scrolled back. */
export function LatestButton({ bottom, onPress }: LatestButtonProps) {
  const colors = useColors();
  // Before iOS 26 there is no glass.
  const hasGlass = isGlassEffectAPIAvailable();
  const Surface = hasGlass ? GlassView : View;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Go to the latest message"
      onPress={onPress}
      style={{ position: "absolute", bottom, alignSelf: "center" }}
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
  );
}
