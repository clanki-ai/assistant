import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { useColors } from "#/lib/theme.ts";

/** What the rows of a group have on their left and right. */
const INSET = 16;

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text
        accessibilityRole="header"
        style={{
          paddingHorizontal: INSET,
          color: useColors().mutedText,
          fontSize: 15,
          fontWeight: "500",
        }}
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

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

export function RowText({ title, detail }: { title: string; detail?: string | undefined }) {
  const colors = useColors();
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ color: colors.text, fontSize: 17 }}>{title}</Text>
      {detail ? <Text style={{ color: colors.mutedText, fontSize: 15 }}>{detail}</Text> : null}
    </View>
  );
}

type RowContent = {
  title: string;
  detail?: string | undefined;
  /** The current state, on the right. */
  value?: string | undefined;
};

export function InfoRow({ title, detail, value, children }: RowContent & { children?: ReactNode }) {
  const colors = useColors();
  return (
    <View
      style={{
        gap: 16,
        paddingVertical: 12,
        paddingHorizontal: INSET,
        backgroundColor: colors.card,
      }}
    >
      <View accessible style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <RowText title={title} detail={detail} />
        {value ? <Text style={{ color: colors.mutedText, fontSize: 15 }}>{value}</Text> : null}
      </View>
      {children}
    </View>
  );
}

type ActionRowProps = RowContent & {
  icon?: SymbolViewProps["name"];
  /** Whether the value asks for something from the user. */
  isAlert?: boolean;
  /** Whether it opens a page. */
  isLink?: boolean;
  isDisabled?: boolean;
  onPress: () => void;
};

export function ActionRow({
  icon,
  title,
  detail,
  value,
  isAlert = false,
  isLink = false,
  isDisabled = false,
  onPress,
}: ActionRowProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, detail, value].filter(Boolean).join(", ")}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 12,
        paddingHorizontal: INSET,
        backgroundColor: pressed ? colors.border : colors.card,
      })}
    >
      {icon === undefined ? null : (
        <SymbolView
          name={icon}
          size={22}
          tintColor={colors.mutedText}
          style={{ width: 26, height: 22 }}
        />
      )}
      <RowText title={title} detail={detail} />
      {value ? (
        <Text
          numberOfLines={1}
          style={{
            flexShrink: 1,
            maxWidth: "50%",
            color: isAlert ? colors.error : colors.mutedText,
            fontSize: 15,
          }}
        >
          {value}
        </Text>
      ) : null}
      {isLink ? (
        <SymbolView name="chevron.right" size={12} weight="semibold" tintColor={colors.mutedText} />
      ) : null}
    </Pressable>
  );
}
