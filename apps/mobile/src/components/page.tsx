import type { ReactNode } from "react";
import { ScrollView } from "react-native";

type PageProps = {
  children: ReactNode;
  /** Makes room for the keyboard. Without a field, the keyboard of a question would move the page. */
  hasTextField?: boolean;
};

export function Page({ children, hasTextField = false }: PageProps) {
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets={hasTextField}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingVertical: 20, paddingHorizontal: 16, gap: 20 }}
    >
      {children}
    </ScrollView>
  );
}
