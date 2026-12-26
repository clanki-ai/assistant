import { eq } from "drizzle-orm";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { getConfig } from "#/config/index.ts";
import { phoneAddressSchema } from "@clanki/contracts/api/devices";
import { parseOrNull } from "@clanki/contracts/parse";
import { appSettings } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

const isSetting = eq(appSettings.name, "phone-address");

type Addresses = {
  /** What the owner entered. */
  entered: string | null;
  /** That of the Tailscale switch. Not stored, so it is only trusted after a check that it works. */
  tailscale: string | null;
};

/** The addresses for phones, in memory because every request needs them. */
export class PhoneAddresses extends Context.Service<PhoneAddresses, Addresses>()(
  "@clanki/server/auth/PhoneAddresses",
) {
  static readonly layer = Layer.effect(
    this,
    Effect.sync((): Addresses => ({ entered: null, tailscale: null })),
  );
}

/** Where phones find this server: through the switch while that works, or else as the owner entered. */
export const getPhoneAddress = PhoneAddresses.useSync(
  ({ entered, tailscale }) => tailscale ?? entered,
);

/** Those of the settings of the server, and both addresses for phones. */
export const getTrustedOrigins = PhoneAddresses.useSync(({ entered, tailscale }) => [
  ...[tailscale, entered].filter((address) => address !== null),
  ...getConfig().auth.trustedOrigins,
]);

/** Run it before the server answers anything. */
export const loadPhoneAddress = Effect.gen(function* () {
  const addresses = yield* PhoneAddresses;
  const row = (yield* query((db) => db.select().from(appSettings).where(isSetting))).at(0);
  addresses.entered = parseOrNull(phoneAddressSchema, row?.value);
});

/** Works at once: requests to the previous address are refused from now on. */
export const savePhoneAddress = Effect.fnUntraced(function* (address: string | null) {
  const addresses = yield* PhoneAddresses;
  yield* query(async (db) =>
    address === null
      ? db.delete(appSettings).where(isSetting)
      : db
          .insert(appSettings)
          .values({ name: "phone-address", value: address })
          .onConflictDoUpdate({ target: appSettings.name, set: { value: address } }),
  );
  addresses.entered = address;
});
