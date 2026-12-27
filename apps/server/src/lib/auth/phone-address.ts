import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { getConfig } from "#/config/index.ts";

/** Where phones reach this server through Tailscale. Not saved, so only trusted after a check that it works. */
export class PhoneAddress extends Context.Service<PhoneAddress, { current: string | null }>()(
  "@clanki/server/auth/PhoneAddress",
) {
  static readonly layer = Layer.sync(this, () => ({ current: null }));
}

export const getPhoneAddress = PhoneAddress.useSync(({ current }) => current);

export const getTrustedOrigins = Effect.map(getPhoneAddress, (address) => [
  ...(address === null ? [] : [address]),
  ...getConfig().auth.trustedOrigins,
]);
