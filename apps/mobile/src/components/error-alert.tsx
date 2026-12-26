import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { BodyText } from "#/components/body-text.tsx";
import { useColors } from "#/lib/theme.ts";

type ErrorAlertProps = {
  title: string;
  error: Error | string | null | undefined;
  /** Helps to solve it. */
  action?: ReactNode;
};

/** Says next to an action or a section that it failed. The title names what failed, `error` why. */
export function ErrorAlert({ title, error, action }: ErrorAlertProps) {
  const colors = useColors();
  if (error === null || error === undefined) {
    return null;
  }
  return (
    <View
      accessibilityRole="alert"
      style={{
        gap: 8,
        padding: 16,
        borderRadius: 14,
        borderCurve: "continuous",
        borderWidth: 1,
        borderColor: colors.error,
      }}
    >
      <Text selectable style={{ color: colors.error, fontSize: 17, fontWeight: "600" }}>
        {title}
      </Text>
      <BodyText>{typeof error === "string" ? error : error.message}</BodyText>
      {action}
    </View>
  );
}
