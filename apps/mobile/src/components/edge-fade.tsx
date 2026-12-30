import { View } from "react-native";

import { useColors } from "#/lib/theme.ts";

type EdgeFadeProps = { edge: "top" | "bottom"; height: number };

/** The rest hides the list, or its text would shine through behind the clock and the title. */
const FADE_HEIGHT = { top: 8, bottom: 16 };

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
        backgroundImage: `linear-gradient(to ${edge}, ${background}00, ${background} ${FADE_HEIGHT[edge]}px)`,
      }}
    />
  );
}
