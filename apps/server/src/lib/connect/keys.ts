import { createIdentity } from "@clanki/connect/identity";
import { toKeyPair } from "@clanki/connect/keys";

import { getConnectSecrets } from "#/config/index.ts";

/** Makes them when there are none yet. */
export function getConnectKeys() {
  const { channel, relay } = getConnectSecrets();
  return {
    channel: toKeyPair(Buffer.from(channel, "base64url")),
    identity: createIdentity(Buffer.from(relay, "base64url")),
  };
}
