import type { ReactNode } from "react";
import { View } from "react-native";

import { useIsCurrentRequest } from "@clanki/client/current-request";
import { ATTENTION, ColorsContext, requestColors, useLaterRequestColors } from "#/lib/theme.ts";

/** What the user can decide. The first that Clanki waits for has the color of the lamp on its head. */
export function RequestCard({ id, children }: { id: string; children: ReactNode }) {
  const isCurrent = useIsCurrentRequest(id);
  const laterColors = useLaterRequestColors();
  return (
    <ColorsContext value={isCurrent ? requestColors : laterColors}>
      <View
        style={{
          gap: 16,
          padding: 16,
          borderRadius: 26,
          borderCurve: "continuous",
          borderWidth: 1,
          borderColor: isCurrent ? ATTENTION : laterColors.border,
          backgroundColor: isCurrent ? ATTENTION : laterColors.card,
        }}
      >
        {children}
      </View>
    </ColorsContext>
  );
}
