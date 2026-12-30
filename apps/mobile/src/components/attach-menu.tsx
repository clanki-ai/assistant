import { GlassView, isGlassEffectAPIAvailable } from "expo-glass-effect";
import { type SFSymbol, SymbolView } from "expo-symbols";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { TRANSITION_EASE_OUT } from "#/lib/motion.ts";
import { useColors } from "#/lib/theme.ts";

type AttachMenuProps = {
  isOpen: boolean;
  onClose: () => void;
  onTakePhoto: () => void;
  onChoosePhotos: () => void;
  onChooseFiles: () => void;
};

/**
 * Opens above its parent. Not the menu of iOS, which covers the button that opens it, and with it the
 * message field.
 */
export function AttachMenu({
  isOpen,
  onClose,
  onTakePhoto,
  onChoosePhotos,
  onChooseFiles,
}: AttachMenuProps) {
  const colors = useColors();
  const { width, height } = useWindowDimensions();
  const isStill = useReducedMotion();
  // Before iOS 26 there is no glass.
  const hasGlass = isGlassEffectAPIAvailable();
  const Surface = hasGlass ? GlassView : View;
  const choose = (start: () => void) => () => {
    onClose();
    start();
  };
  return (
    <>
      {isOpen ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close menu"
          onPress={onClose}
          // Reaches over the whole screen, from wherever the parent is.
          style={{
            position: "absolute",
            top: -height,
            bottom: -height,
            left: -width,
            right: -width,
          }}
        />
      ) : null}
      <Animated.View
        pointerEvents={isOpen ? "auto" : "none"}
        accessibilityElementsHidden={!isOpen}
        style={{
          position: "absolute",
          bottom: "100%",
          left: 0,
          marginBottom: 8,
          opacity: isOpen ? 1 : 0,
          transform: [{ scale: isOpen || isStill ? 1 : 0.9 }],
          transformOrigin: "bottom left",
          transitionProperty: ["opacity", "transform"],
          transitionDuration: isOpen ? 150 : 120,
          transitionTimingFunction: TRANSITION_EASE_OUT,
        }}
      >
        <Surface
          style={{
            minWidth: 210,
            paddingVertical: 8,
            borderRadius: 26,
            borderCurve: "continuous",
            borderWidth: hasGlass ? 0 : 1,
            borderColor: colors.border,
            backgroundColor: hasGlass ? undefined : colors.card,
          }}
        >
          <Option label="Take photo" symbol="camera" onPress={choose(onTakePhoto)} />
          <Option label="Choose photos" symbol="photo" onPress={choose(onChoosePhotos)} />
          <Option label="Choose files" symbol="folder" onPress={choose(onChooseFiles)} />
        </Surface>
      </Animated.View>
    </>
  );
}

type OptionProps = { label: string; symbol: SFSymbol; onPress: () => void };

function Option({ label, symbol, onPress }: OptionProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44,
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        paddingHorizontal: 20,
        opacity: pressed ? 0.5 : 1,
      })}
    >
      <SymbolView name={symbol} size={20} tintColor={colors.text} />
      <Text style={{ color: colors.text, fontSize: 17 }}>{label}</Text>
    </Pressable>
  );
}
