import { useHeaderHeight } from "expo-router/react-navigation";
import type { ReactNode } from "react";
import { Platform, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type PageProps = {
  children: ReactNode;
  /** Makes room for the keyboard. Without a field, the keyboard of a question would move the page. */
  hasTextField?: boolean;
};

const PADDING = 20;
/** Before iOS 26, a page starts under the header instead of behind it. */
const IS_BEHIND_HEADER = Number.parseFloat(String(Platform.Version)) >= 26;

export function Page({ children, hasTextField = false }: PageProps) {
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      // "automatic" makes room for the header with a negative scroll position. React Native does not know that
      // when the keyboard moves, and scrolls the page to 0, which puts its top behind the header.
      contentInsetAdjustmentBehavior={hasTextField ? "never" : "automatic"}
      automaticallyAdjustKeyboardInsets={hasTextField}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        paddingTop: PADDING + (hasTextField && IS_BEHIND_HEADER ? headerHeight : 0),
        paddingBottom: PADDING + (hasTextField ? insets.bottom : 0),
        paddingHorizontal: 16,
        gap: 20,
      }}
    >
      {children}
    </ScrollView>
  );
}
