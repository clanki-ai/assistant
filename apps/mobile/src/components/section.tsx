import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ReactElement, type ReactNode, useState } from "react";
import { ActivityIndicator, Pressable, Switch, Text, View } from "react-native";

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

type RowTextProps = {
  title: string;
  detail?: string | undefined;
  /** For a detail that somebody else wrote, which can be very long. */
  detailLines?: number | undefined;
  isDestructive?: boolean;
  /** Gray, while the user cannot use the row yet. */
  isMuted?: boolean;
};

export function RowText({
  title,
  detail,
  detailLines,
  isDestructive = false,
  isMuted = false,
}: RowTextProps) {
  const colors = useColors();
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text
        style={{
          color: isDestructive ? colors.error : isMuted ? colors.mutedText : colors.text,
          fontSize: 17,
        }}
      >
        {title}
      </Text>
      {detail ? (
        <Text numberOfLines={detailLines} style={{ color: colors.mutedText, fontSize: 15 }}>
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

type RowContent = {
  title: string;
  detail?: string | undefined;
  /** The current state, on the right. */
  value?: string | undefined;
  isLoading?: boolean;
};

export function InfoRow({
  title,
  detail,
  value,
  isLoading = false,
  children,
}: RowContent & { children?: ReactNode }) {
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
        <RowText title={title} detail={detail} isMuted={isLoading} />
        {value ? <Text style={{ color: colors.mutedText, fontSize: 15 }}>{value}</Text> : null}
        {isLoading ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
      </View>
      {children}
    </View>
  );
}

type ActionRowProps = RowContent & {
  icon?: SymbolViewProps["name"];
  /** In the place of the icon. */
  image?: ReactElement;
  /** Whether the value asks for something from the user. */
  isAlert?: boolean;
  isLink?: boolean;
  isDestructive?: boolean;
  detailLines?: number;
  isDisabled?: boolean;
  onPress: () => void;
};

export function ActionRow({
  icon,
  image,
  title,
  detail,
  value,
  isLoading = false,
  isAlert = false,
  isLink = false,
  isDestructive = false,
  detailLines,
  isDisabled = false,
  onPress,
}: ActionRowProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, detail, isLoading ? "Loading" : value].filter(Boolean).join(", ")}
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
      {image}
      {icon === undefined ? null : (
        <SymbolView
          name={icon}
          size={22}
          tintColor={colors.mutedText}
          style={{ width: 26, height: 22 }}
        />
      )}
      <RowText
        title={title}
        detail={detail}
        detailLines={detailLines}
        isDestructive={isDestructive}
      />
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
      {isLoading ? <ActivityIndicator /> : null}
      {isLink ? (
        <SymbolView name="chevron.right" size={12} weight="semibold" tintColor={colors.mutedText} />
      ) : null}
    </Pressable>
  );
}

type SwitchRowProps = {
  title: string;
  detail?: string | undefined;
  isOn: boolean;
  /** Meanwhile, the switch shows what the user chose. */
  isChanging: boolean;
  isLoading?: boolean;
  onChange: (isOn: boolean) => void;
  /** What went wrong with it. */
  children?: ReactNode;
};

export function SwitchRow({
  title,
  detail,
  isOn,
  isChanging,
  isLoading = false,
  onChange,
  children,
}: SwitchRowProps) {
  const colors = useColors();
  const [wanted, setWanted] = useState(false);
  return (
    <View
      style={{
        gap: 12,
        paddingVertical: 12,
        paddingHorizontal: INSET,
        backgroundColor: colors.card,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <RowText title={title} detail={detail} isMuted={isLoading} />
        {isLoading ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
        <Switch
          accessibilityLabel={title}
          accessibilityHint={detail}
          value={isChanging ? wanted : isOn}
          disabled={isChanging || isLoading}
          onValueChange={(next) => {
            setWanted(next);
            onChange(next);
          }}
        />
      </View>
      {children}
    </View>
  );
}

type RowActionProps = {
  label: string;
  /** What VoiceOver reads, because the same action is in every row. */
  spokenLabel: string;
  isDestructive?: boolean;
  isDisabled: boolean;
  onPress: () => void;
};

export function RowAction({
  label,
  spokenLabel,
  isDestructive = false,
  isDisabled,
  onPress,
}: RowActionProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spokenLabel}
      disabled={isDisabled}
      hitSlop={12}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: isDisabled || pressed ? 0.5 : 1 })}
    >
      <Text style={{ color: isDestructive ? colors.error : colors.link, fontSize: 17 }}>
        {label}
      </Text>
    </Pressable>
  );
}
