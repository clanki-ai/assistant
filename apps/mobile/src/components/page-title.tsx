import { Text } from "react-native";

import { useColors } from "#/lib/theme.ts";

type PageTitleProps = { children: string; numberOfLines?: number | undefined };

/** The whole name of what the page is about, which can be too long for the bar. */
export function PageTitle({ children, numberOfLines }: PageTitleProps) {
  return (
    <Text
      accessibilityRole="header"
      // As the large titles of iOS, which grow less than text.
      maxFontSizeMultiplier={1.3}
      numberOfLines={numberOfLines}
      style={{ color: useColors().text, fontSize: 28, lineHeight: 34, fontWeight: "700" }}
    >
      {children}
    </Text>
  );
}
