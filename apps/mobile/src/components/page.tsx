import type { ReactNode } from "react";
import { ScrollView } from "react-native";

type PageProps = {
  children: ReactNode;
  /** Makes room for the keyboard. Without a field, the keyboard of a question would move the page. */
  hasTextField?: boolean;
  /**
   * Keeps React Native from scrolling the top below the header while the keyboard moves, which looks like a
   * jump. Only for a page that gets longer when the keyboard closes: another one can stay scrolled too far.
   */
  keepsOffset?: boolean;
};

export function Page({ children, hasTextField = false, keepsOffset = false }: PageProps) {
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets={hasTextField}
      scrollToOverflowEnabled={keepsOffset}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingVertical: 20, paddingHorizontal: 16, gap: 20 }}
    >
      {children}
    </ScrollView>
  );
}
