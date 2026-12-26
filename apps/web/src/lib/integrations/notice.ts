import { eq } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { appSettings } from "#/db/schema.ts";

/** Written by a migration when Gmail was connected through Google's API. */
const isNotice = eq(appSettings.name, "gmail-notice");

/** Whether to tell the user that Gmail has to be connected again. Until they have seen it. */
export async function hasGmailNotice(): Promise<boolean> {
  return (await getDb().select().from(appSettings).where(isNotice)).length > 0;
}

export async function dismissGmailNotice(): Promise<void> {
  await getDb().delete(appSettings).where(isNotice);
}
