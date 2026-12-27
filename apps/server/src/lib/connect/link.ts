import { createHash } from "node:crypto";

import * as Effect from "effect/Effect";

import { formatPublicKey } from "@clanki/connect/keys";
import { MAX_DEVICES } from "@clanki/contracts/connect/relay";
import { AppError } from "@clanki/contracts/errors";

import { getConfig } from "#/config/index.ts";
import { PAIRING_LINK_LIFETIME_MINUTES, saveOneTimeToken } from "#/lib/auth/links.ts";
import { createToken } from "#/lib/auth/tokens.ts";

import { listRelayDevices } from "./devices.ts";
import { getConnectKeys } from "./keys.ts";

class TooManyDevices extends AppError {
  readonly _tag = "TooManyDevices";

  constructor() {
    super(
      `Connect allows ${MAX_DEVICES} devices. Remove one first, or wait until unused codes have expired.`,
      "too_many_devices",
      409,
    );
  }
}

/** Not `https://`, because a page on the domain of the relay could read what is behind the `#`. */
export const createConnectLink = Effect.gen(function* () {
  if ((yield* listRelayDevices).length >= MAX_DEVICES) {
    return yield* Effect.fail(new TooManyDevices());
  }
  const { secret: deviceToken } = createToken();
  const { id, token, expiresAt } = yield* saveOneTimeToken(
    PAIRING_LINK_LIFETIME_MINUTES,
    createHash("sha256").update(deviceToken).digest("base64url"),
  );
  const { channel, identity } = getConnectKeys();
  const link = new URL("clanki://connect");
  link.search = new URLSearchParams({
    relay: new URL(getConfig().connectRelay).host,
    server: identity.serverId,
    key: formatPublicKey(channel.publicKey),
  }).toString();
  link.hash = `${deviceToken}.${token}`;
  return { id, href: link.href, expiresAt };
});
