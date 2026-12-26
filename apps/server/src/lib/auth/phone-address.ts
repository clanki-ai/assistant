import { eq } from "drizzle-orm";

import { getConfig } from "#/config/index.ts";
import { phoneAddressSchema } from "@clanki/contracts/api/devices";
import type { Database } from "@clanki/db";
import { appSettings } from "@clanki/db/schema";

const isSetting = eq(appSettings.name, "phone-address");

/** Needed for every request. On `globalThis` for the reloads of the development server. */
const holder = globalThis as typeof globalThis & { clankiPhoneAddress?: string | null };

/** Where phones find this server, or null when the owner has not said so. */
export function getPhoneAddress(): string | null {
  return holder.clankiPhoneAddress ?? null;
}

/** Those of the settings of the server, and the address that the owner entered in the desktop app. */
export function getTrustedOrigins(): string[] {
  const { trustedOrigins } = getConfig().auth;
  const address = getPhoneAddress();
  return address === null ? trustedOrigins : [address, ...trustedOrigins];
}

/** Call it before the server answers anything. */
export async function loadPhoneAddress(db: Database): Promise<void> {
  const row = (await db.select().from(appSettings).where(isSetting)).at(0);
  holder.clankiPhoneAddress = phoneAddressSchema.safeParse(row?.value).data ?? null;
}

/** Works at once: requests to the previous address are refused from now on. */
export async function savePhoneAddress(db: Database, address: string | null): Promise<void> {
  if (address === null) {
    await db.delete(appSettings).where(isSetting);
  } else {
    await db
      .insert(appSettings)
      .values({ name: "phone-address", value: address })
      .onConflictDoUpdate({ target: appSettings.name, set: { value: address } });
  }
  holder.clankiPhoneAddress = address;
}
