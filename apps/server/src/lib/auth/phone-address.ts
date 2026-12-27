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
  entered: string | null;
  /** Not stored, so that it is only trusted after a check that it works. */
  tailscale: string | null;
};

export class PhoneAddresses extends Context.Service<PhoneAddresses, Addresses>()(
  "@clanki/server/auth/PhoneAddresses",
) {
  static readonly layer = Layer.sync(this, () => ({ entered: null, tailscale: null }));
}

export const getPhoneAddress = PhoneAddresses.useSync(
  ({ entered, tailscale }) => tailscale ?? entered,
);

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
