import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { useColors } from "#/lib/theme.ts";

type ComposerProps = {
  isRunning: boolean;
  isSending: boolean;
  isStopping: boolean;
  /** Calls `onSent` once the server has the message. Until then it stays here. */
  onSend: (text: string, onSent: () => void) => void;
  onStop: () => void;
};

export function Composer({ isRunning, isSending, isStopping, onSend, onStop }: ComposerProps) {
  const colors = useColors();
  const [text, setText] = useState("");
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "flex-end",
        gap: 8,
        padding: 6,
        borderRadius: 26,
        borderCurve: "continuous",
        backgroundColor: colors.card,
      }}
    >
      <TextInput
        placeholder="Message Clanki…"
        placeholderTextColor={colors.mutedText}
        multiline
        editable={!isSending}
        value={text}
        onChangeText={setText}
        style={{
          flex: 1,
          minHeight: 40,
          maxHeight: 160,
          paddingTop: 9,
          paddingBottom: 9,
          paddingHorizontal: 12,
          fontSize: 17,
          color: colors.text,
        }}
      />
      {isRunning ? (
        <RoundButton label="Stop" symbol="■" isDisabled={isStopping} onPress={onStop} />
      ) : (
        <RoundButton
          label="Send message"
          symbol="↑"
          isDisabled={isSending || text.trim() === ""}
          onPress={() => onSend(text.trim(), () => setText(""))}
        />
      )}
    </View>
  );
}

type RoundButtonProps = {
  label: string;
  symbol: string;
  isDisabled: boolean;
  onPress: () => void;
};

function RoundButton({ label, symbol, isDisabled, onPress }: RoundButtonProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={isDisabled}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 20,
        backgroundColor: colors.primary,
        opacity: isDisabled ? 0.4 : pressed ? 0.7 : 1,
      })}
    >
      <Text style={{ color: colors.primaryText, fontSize: 20, fontWeight: "600" }}>{symbol}</Text>
    </Pressable>
  );
}
