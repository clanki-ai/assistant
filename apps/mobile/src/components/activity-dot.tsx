import { useEffect } from "react";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { useColors } from "#/lib/theme.ts";

export function ActivityDot() {
  const colors = useColors();
  const opacity = useSharedValue(1);
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- starts an animation
  useEffect(() => {
    opacity.set(withRepeat(withTiming(0.4, { duration: 1_000 }), -1, true));
  }, [opacity]);
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Animated.View
      style={[{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary }, pulse]}
    />
  );
}
