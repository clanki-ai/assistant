import { useRouter } from "expo-router";
import { View } from "react-native";

import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { HeadlineText } from "#/components/headline-text.tsx";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";

/** Fills the chat before the first message, as long as no AI can answer one. */
export function ConnectAi({ providers }: { providers: readonly ProviderInfo[] }) {
  const router = useRouter();
  const names = providers.map(({ displayName }) => displayName).join(" or ");
  return (
    <View style={{ gap: 20 }}>
      <View style={{ gap: 8 }}>
        <HeadlineText>Connect your AI</HeadlineText>
        <BodyText isMuted isCentered>
          {`Clanki uses your own ${names} plan to answer you.`}
        </BodyText>
      </View>
      <Button isPrimary label={`Use ${names}`} onPress={() => router.push("/settings/providers")} />
    </View>
  );
}
