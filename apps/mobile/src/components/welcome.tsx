import { Text, View } from "react-native";

import { ClankiMark } from "#/components/clanki-mark.tsx";
import { HeadlineText } from "#/components/headline-text.tsx";
import { useColors } from "#/lib/theme.ts";

/** Fills the chat before the first message. */
export function Welcome() {
  const colors = useColors();
  return (
    <View style={{ alignItems: "center", gap: 16 }}>
      <ClankiMark size={56} />
      <View style={{ gap: 8 }}>
        <HeadlineText>What can I do for you?</HeadlineText>
        <Text style={{ color: colors.mutedText, fontSize: 15, textAlign: "center" }}>
          For example:
        </Text>
        <Text style={{ color: colors.text, fontSize: 17, lineHeight: 26, textAlign: "center" }}>
          {"“Keep track of what I spend”\n“Remind me to water the plants”"}
        </Text>
      </View>
    </View>
  );
}
