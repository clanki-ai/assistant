import type { ReactNode } from "react";
import { ScrollView } from "react-native";

/** The content of a screen, below its title. */
export function Page({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 20, gap: 20 }}
    >
      {children}
    </ScrollView>
  );
}
