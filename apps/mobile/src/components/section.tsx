import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { useColors } from "#/lib/theme.ts";

/** A part of a screen with a title. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <Text
        accessibilityRole="header"
        style={{ color: useColors().text, fontSize: 20, lineHeight: 26, fontWeight: "600" }}
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

/** Rows that belong together. The lines between them are its background, so each row has its own. */
export function RowGroup({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        gap: 1,
        borderRadius: 14,
        borderCurve: "continuous",
        overflow: "hidden",
        backgroundColor: useColors().border,
      }}
    >
      {children}
    </View>
  );
}

/** One of several options. */
export function OptionRow({
  label,
  detail,
  isChosen,
  isDisabled = false,
  onPress,
}: {
  label: string;
  detail?: string | undefined;
  isChosen: boolean;
  isDisabled?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      accessibilityState={{ checked: isChosen, disabled: isDisabled }}
      disabled={isDisabled || isChosen}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 50,
        paddingVertical: 12,
        paddingHorizontal: 16,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        backgroundColor: pressed ? colors.border : colors.card,
      })}
    >
      <RowText title={label} detail={detail} isMuted={isDisabled && !isChosen} />
      {isChosen ? (
        <Text style={{ color: colors.text, fontSize: 17, fontWeight: "600" }}>✓</Text>
      ) : null}
    </Pressable>
  );
}

export function RowText({
  title,
  detail,
  isMuted = false,
}: {
  title: string;
  detail?: string | undefined;
  isMuted?: boolean;
}) {
  const colors = useColors();
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ color: isMuted ? colors.mutedText : colors.text, fontSize: 17 }}>{title}</Text>
      {detail ? <Text style={{ color: colors.mutedText, fontSize: 15 }}>{detail}</Text> : null}
    </View>
  );
}
