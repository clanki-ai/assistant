import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ReactElement, type ReactNode, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  Switch,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import { AttentionDot } from "#/components/attention-dot.tsx";
import { useColors } from "#/lib/theme.ts";

/** What the rows of a group have on their left and right. */
const INSET = 16;

type SectionProps = {
  title: string;
  /** Explains the group, below it. */
  hint?: string | undefined;
  children: ReactNode;
};

export function Section({ title, hint, children }: SectionProps) {
  const colors = useColors();
  return (
    <View style={{ gap: 8 }}>
      <Text
        accessibilityRole="header"
        style={{
          paddingHorizontal: INSET,
          color: colors.mutedText,
          fontSize: 15,
          fontWeight: "500",
        }}
      >
        {title}
      </Text>
      {children}
      {hint === undefined ? null : (
        <Text
          style={{
            paddingHorizontal: INSET,
            color: colors.mutedText,
            fontSize: 15,
            lineHeight: 20,
          }}
        >
          {hint}
        </Text>
      )}
    </View>
  );
}

type RowIconProps = { name: SymbolViewProps["name"]; isDestructive: boolean };

function RowIcon({ name, isDestructive }: RowIconProps) {
  const colors = useColors();
  return (
    <SymbolView
      name={name}
      size={22}
      tintColor={isDestructive ? colors.error : colors.mutedText}
      style={{ width: 26, height: 22 }}
    />
  );
}

/** Says that a press opens another screen, or a choice. */
export function Chevron({ isChoice = false }: { isChoice?: boolean }) {
  const { fontScale } = useWindowDimensions();
  return (
    <SymbolView
      name={isChoice ? "chevron.up.chevron.down" : "chevron.right"}
      size={12 * Math.min(fontScale, 1.5)}
      weight="semibold"
      tintColor={useColors().mutedText}
    />
  );
}

export function RowGroup({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        gap: 1,
        borderRadius: 20,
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
  text,
  isLoading = false,
  children,
}: RowContent & {
  /** What the title is the name of, for a text that is too long for a value. */
  text?: string | undefined;
  children?: ReactNode;
}) {
  const colors = useColors();
  const isStacked = useWindowDimensions().fontScale > 1.3;
  const fact = text ?? value;
  return (
    <View
      style={{
        gap: 16,
        paddingVertical: 12,
        paddingHorizontal: INSET,
        backgroundColor: colors.card,
      }}
    >
      {fact ? (
        <View
          accessible
          style={
            text || isStacked
              ? { gap: 2 }
              : { flexDirection: "row", justifyContent: "space-between", gap: 16 }
          }
        >
          <Text style={{ color: colors.mutedText, fontSize: text ? 15 : 17 }}>{title}</Text>
          <Text style={{ flexShrink: 1, color: colors.text, fontSize: 17 }}>{fact}</Text>
        </View>
      ) : (
        <View accessible style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <RowText title={title} detail={detail} isMuted={isLoading} />
          {isLoading ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
        </View>
      )}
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
  /** A dot, with what VoiceOver says for it. */
  attention?: string | undefined;
  isLink?: boolean;
  /** Whether it opens a menu, from which the user chooses the value. */
  isChoice?: boolean;
  /** Whether this is the one in use, in a list to choose from. */
  isChosen?: boolean;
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
  attention,
  isLink = false,
  isChoice = false,
  isChosen,
  isDestructive = false,
  detailLines,
  isDisabled = false,
  onPress,
}: ActionRowProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, detail, isLoading ? "Loading" : value, attention]
        .filter(Boolean)
        .join(", ")}
      accessibilityState={{ selected: isChosen }}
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
      {icon === undefined ? null : <RowIcon name={icon} isDestructive={isDestructive} />}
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
      {attention === undefined ? null : <AttentionDot />}
      {isChosen ? (
        <SymbolView name="checkmark" size={16} weight="semibold" tintColor={colors.link} />
      ) : null}
      {isLink || isChoice ? <Chevron isChoice={isChoice} /> : null}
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
  /** Something else decides it, which the detail names. */
  isLocked?: boolean;
  onChange: (isOn: boolean) => void;
  /** What there is to say or do about it now, below it. */
  children?: ReactNode;
};

export function SwitchRow({
  title,
  detail,
  isOn,
  isChanging,
  isLoading = false,
  isLocked = false,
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
          disabled={isChanging || isLoading || isLocked}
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
