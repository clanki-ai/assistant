import { createHash } from "node:crypto";

import * as Effect from "effect/Effect";

import { formatPublicKey } from "@clanki/connect/keys";
import { MAX_DEVICES } from "@clanki/contracts/connect/relay";
import { AppError } from "@clanki/contracts/errors";

import { getConfig } from "#/config/index.ts";
import {
  INVITE_LIFETIME_MINUTES,
  PAIRING_LINK_LIFETIME_MINUTES,
  saveOneTimeToken,
} from "#/lib/auth/links.ts";
import { createToken } from "#/lib/auth/tokens.ts";

import { listRelayDevices } from "./devices.ts";
import { getConnectKeys } from "./keys.ts";

class TooManyDevices extends AppError {
  readonly _tag = "TooManyDevices";

  constructor() {
    super(
      `Connect allows ${MAX_DEVICES} devices, with those of guests. Remove one first, or wait until unused links have expired.`,
      "too_many_devices",
      409,
    );
  }
}

export const requireRoomForDevice = Effect.gen(function* () {
  if ((yield* listRelayDevices).length >= MAX_DEVICES) {
    return yield* Effect.fail(new TooManyDevices());
  }
});

/** Not `https://`, because a page on the domain of the relay could read what is behind the `#`. */
const createLink = Effect.fnUntraced(function* (
  lifetimeMinutes: number,
  invited: { memberId: string; space: string } | null,
) {
  yield* requireRoomForDevice;
  const { secret: deviceToken } = createToken();
  const { id, token, expiresAt } = yield* saveOneTimeToken(lifetimeMinutes, {
    relayDevice: createHash("sha256").update(deviceToken).digest("base64url"),
    memberId: invited?.memberId ?? null,
  });
  const { channel, identity } = getConnectKeys();
  const link = new URL("clanki://connect");
  link.search = new URLSearchParams({
    relay: new URL(getConfig().connectRelay).host,
    server: identity.serverId,
    key: formatPublicKey(channel.publicKey),
    ...(invited && { space: invited.space }),
  }).toString();
  link.hash = `${deviceToken}.${token}`;
  return { id, href: link.href, expiresAt };
});

export const createConnectLink = createLink(PAIRING_LINK_LIFETIME_MINUTES, null);

/**
 * Opens a session that reaches only the space of this member. It has the name of the space, so that the
 * phone can say what it is before it connects.
 */
export const createInviteLink = (memberId: string, space: string) =>
  createLink(INVITE_LIFETIME_MINUTES, { memberId, space });
