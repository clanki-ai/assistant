import { View } from "react-native";

import { describeLimit, EVEN_PACE_HINT } from "@clanki/client/limits";
import { limitsQuery, reloadLimits } from "@clanki/client/data/ai-provider";
import { useMutation } from "@clanki/client/react";
import type { UsageLimit } from "@clanki/contracts/providers/limits";
import { BodyText } from "#/components/body-text.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { RowText } from "#/components/section.tsx";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export function ProviderLimits({ provider }: { provider: string }) {
  const { data, error } = useScreenQuery(limitsQuery(provider));
  const reload = useMutation(reloadLimits);

  return (
    <>
      <LoadError
        title="Could not load the limits"
        error={error}
        isRetrying={reload.isPending}
        onRetry={() => reload.run(provider)}
      />
      {data?.limits.map((limit) => (
        <Limit key={limit.id} limit={limit} now={data.loadedAt} />
      ))}
      {data?.limits.some(({ startedAt }) => startedAt) ? (
        <BodyText isMuted>{EVEN_PACE_HINT}</BodyText>
      ) : null}
    </>
  );
}

function Limit({ limit, now }: { limit: UsageLimit; now: number }) {
  const colors = useColors();
  const { left, evenLeft, text } = describeLimit(limit, now);
  return (
    <View accessible style={{ gap: 8 }}>
      <View style={{ flexDirection: "row" }}>
        <RowText title={limit.name} detail={text} />
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.border }}>
        <View
          style={{
            width: `${left}%`,
            height: "100%",
            borderRadius: 4,
            backgroundColor: colors.primary,
          }}
        />
        {evenLeft === null ? null : (
          <View
            style={{
              position: "absolute",
              left: `${evenLeft}%`,
              top: -2,
              bottom: -2,
              width: 2,
              marginLeft: -1,
              borderRadius: 1,
              backgroundColor: colors.text,
            }}
          />
        )}
      </View>
    </View>
  );
}
