import { isProviderName, type ProviderName } from "@clanki/providers";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { ModelChoice } from "@clanki/contracts/api/schemas";
import { parseJsonRecord, parseOrNull } from "@clanki/contracts/parse";
import { nonEmptyStringSchema, recordOf, withDefault } from "@clanki/contracts/schema";
import { appSettings } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

const SETTING = "ai";

const providerNameSchema = Schema.String.pipe(Schema.refine(isProviderName));
/** Null for the provider's own default. */
const modelSchema = Schema.NullOr(nonEmptyStringSchema).pipe((schema) => withDefault(schema, null));
/** By the name of the provider. */
const modelsSchema = recordOf(Schema.Struct({ chat: modelSchema, automation: modelSchema }));

export type AiPurpose = ModelChoice["purpose"];
type AiSettings = { provider: ProviderName | null; models: typeof modelsSchema.Type };

export const loadAiSettings = Effect.gen(function* () {
  const rows = yield* query((db) =>
    db.select().from(appSettings).where(eq(appSettings.name, SETTING)),
  );
  const { provider, models } = parseJsonRecord(rows.at(0)?.value ?? "{}");
  const settings: AiSettings = {
    provider: parseOrNull(providerNameSchema, provider),
    models: parseOrNull(modelsSchema, models) ?? {},
  };
  return settings;
});

function saveAiSettings(settings: AiSettings) {
  const value = JSON.stringify(settings);
  return query((db) =>
    db
      .insert(appSettings)
      .values({ name: SETTING, value })
      .onConflictDoUpdate({ target: appSettings.name, set: { value } }),
  );
}

export const chooseAiProvider = Effect.fnUntraced(function* (provider: ProviderName) {
  yield* saveAiSettings({ ...(yield* loadAiSettings), provider });
});

export const chooseAiModel = Effect.fnUntraced(function* (
  provider: ProviderName,
  { purpose, model }: ModelChoice,
) {
  const { models, ...settings } = yield* loadAiSettings;
  const current = models[provider] ?? { chat: null, automation: null };
  yield* saveAiSettings({
    ...settings,
    models: { ...models, [provider]: { ...current, [purpose]: model } },
  });
});
