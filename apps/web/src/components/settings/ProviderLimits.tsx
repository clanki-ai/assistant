import { describeLimit, EVEN_PACE_HINT } from "@clanki/client/limits";
import { limitsQuery } from "@clanki/client/data/ai-provider";
import { useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import type { UsageLimit } from "@clanki/contracts/providers/limits";

export function ProviderLimits({ provider }: { provider: string }) {
  const { data, error } = useQuery(limitsQuery(provider));
  if (!data && !error) {
    return <p className="m-0 text-muted-foreground">Loading the limits…</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      <ErrorAlert title="Could not load the limits" error={error} />
      {data?.limits.map((limit) => (
        <Limit key={limit.id} limit={limit} now={data.loadedAt} />
      ))}
      {data?.limits.some(({ startedAt }) => startedAt) ? (
        <p className="m-0 text-xs text-muted-foreground">{EVEN_PACE_HINT}</p>
      ) : null}
    </div>
  );
}

function Limit({ limit, now }: { limit: UsageLimit; now: number }) {
  const { left, evenLeft, text } = describeLimit(limit, now);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap justify-between gap-x-3">
        <span>{limit.name}</span>
        <span className="text-muted-foreground tabular-nums">{text}</span>
      </div>
      <div
        role="meter"
        aria-label={limit.name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={left}
        aria-valuetext={text}
        className="relative h-2 rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-muted-foreground" style={{ width: `${left}%` }} />
        {evenLeft === null ? null : (
          <div
            className="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
            style={{ left: `${evenLeft}%` }}
          />
        )}
      </div>
    </div>
  );
}
