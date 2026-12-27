import { View } from "react-native";

import { useColors } from "#/lib/theme.ts";

type EdgeFadeProps = { edge: "top" | "bottom"; height: number };

/** Lets a list disappear behind the bars. iOS does this itself, but not for a list that is upside down. */
export function EdgeFade({ edge, height }: EdgeFadeProps) {
  const { background } = useColors();
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        [edge]: 0,
        height,
        backgroundImage: `linear-gradient(to ${edge}, ${background}00, ${background}f2 28%, ${background})`,
      }}
    />
  );
}
