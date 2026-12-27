import type { ReactNode } from "react";
import { ScrollView } from "react-native";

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
