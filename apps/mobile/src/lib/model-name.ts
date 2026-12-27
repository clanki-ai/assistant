import { findModelId, modelsQuery } from "@clanki/client/data/ai-provider";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";
import type { ModelChoice } from "@clanki/contracts/providers/model";

/** The name for the user, or what comes closest until the models have loaded. */
export function useModelName(providers: readonly ProviderInfo[], choice: ModelChoice | null) {
  const chosen = providers.find(({ name }) => name === choice?.provider);
  const { data: available } = useScreenQuery(
    chosen?.status.state === "ready" ? modelsQuery(chosen.name) : null,
  );
  const id = choice ? findModelId(choice, available) : undefined;
  return available?.find((model) => model.id === id)?.name ?? id ?? chosen?.displayName;
}
