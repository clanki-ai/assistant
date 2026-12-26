import { eq } from "drizzle-orm";

import { getConfig } from "#/config/index.ts";
import { phoneAddressSchema } from "@clanki/contracts/api/devices";
import { parseOrNull } from "@clanki/contracts/parse";
import type { Database } from "@clanki/db";
import { appSettings } from "@clanki/db/schema";

const isSetting = eq(appSettings.name, "phone-address");

/** Needed for every request. On `globalThis` for the reloads of the development server. */
const holder = globalThis as typeof globalThis & {
  /** What the owner entered. */
  clankiPhoneAddress?: string | null;
  /** That of the Tailscale switch. Not stored, so it is only trusted after a check that it works. */
  clankiTailscaleAddress?: string | null;
};

/** Where phones find this server: through the switch while that works, or else as the owner entered. */
export function getPhoneAddress(): string | null {
  return holder.clankiTailscaleAddress ?? holder.clankiPhoneAddress ?? null;
}

export function setTailscaleAddress(address: string | null): void {
  holder.clankiTailscaleAddress = address;
}

/** Those of the settings of the server, and both addresses for phones. */
export function getTrustedOrigins(): string[] {
  const { trustedOrigins } = getConfig().auth;
  const addresses = [holder.clankiTailscaleAddress, holder.clankiPhoneAddress];
  return [...addresses.filter((address) => typeof address === "string"), ...trustedOrigins];
}

/** Call it before the server answers anything. */
export async function loadPhoneAddress(db: Database): Promise<void> {
  const row = (await db.select().from(appSettings).where(isSetting)).at(0);
  holder.clankiPhoneAddress = parseOrNull(phoneAddressSchema, row?.value);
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
