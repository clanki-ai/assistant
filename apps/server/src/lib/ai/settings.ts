import { isProviderName, type ProviderName } from "@clanki/providers";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { getDb } from "@clanki/db";
import { appSettings } from "@clanki/db/schema";
import { parseJsonRecord } from "@clanki/contracts/zod/json";

const SETTING = "ai";

const providerNameSchema = z.string().refine(isProviderName);
const modelsSchema = z.object({
  /** Null for the provider's own default. */
  chat: z.string().min(1).nullable().default(null),
  automation: z.string().min(1).nullable().default(null),
});

const aiSettingsSchema = z.object({
  provider: providerNameSchema.nullable().catch(null),
  models: z.partialRecord(providerNameSchema, modelsSchema).catch({}),
});

export type AiPurpose = keyof z.infer<typeof modelsSchema>;
export type AiSettings = z.infer<typeof aiSettingsSchema>;

export async function loadAiSettings(): Promise<AiSettings> {
  const rows = await getDb().select().from(appSettings).where(eq(appSettings.name, SETTING));
  const row = rows.at(0);
  return aiSettingsSchema.parse(row ? parseJsonRecord(row.value) : {});
}

async function saveAiSettings(settings: AiSettings): Promise<void> {
  const value = JSON.stringify(settings);
  await getDb()
    .insert(appSettings)
    .values({ name: SETTING, value })
    .onConflictDoUpdate({ target: appSettings.name, set: { value } });
}

export async function chooseAiProvider(provider: ProviderName): Promise<void> {
  await saveAiSettings({ ...(await loadAiSettings()), provider });
}

export async function chooseAiModel(
  provider: ProviderName,
  purpose: AiPurpose,
  model: string | null,
): Promise<void> {
  const { models, ...settings } = await loadAiSettings();
  const current = modelsSchema.parse(models[provider] ?? {});
  await saveAiSettings({
    ...settings,
    models: { ...models, [provider]: { ...current, [purpose]: model } },
  });
}
