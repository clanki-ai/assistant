import { setTimeout as sleep } from "node:timers/promises";

import type * as Schema from "effect/Schema";

import type { PairingLink } from "@clanki/contracts/api/devices";
import {
  connectAccountApi,
  connectApi,
  pairingLinksApi,
  sessionApi,
} from "@clanki/contracts/api/endpoints";
import { apiFailureSchema, apiSuccessSchema, type Credential } from "@clanki/contracts/api/schemas";
import { parseJsonRecord, parseOrNull, parseUnknown } from "@clanki/contracts/parse";

const CHECK_EVERY_MS = 1_000;
/** For the relay to answer. */
const REACH_TIMEOUT_MS = 30_000;

type Options = {
  origin: string;
  secret: string;
  /** Someone has to confirm it in a browser, on any device. */
  onSignIn: (signIn: { url: string; code: string }) => void;
};

/**
 * What the settings of the desktop app do, for a server without one: turns on Connect, has the owner
 * sign in, and gives a link for a device. The running server does it, because it holds the connection.
 */
export async function turnOnConnect({ origin, secret, onSignIn }: Options): Promise<PairingLink> {
  const { send, end } = await openLocalSession(origin, secret);
  try {
    await send(connectApi.path, "PUT", connectApi.endpoints.PUT.data, { isOn: true });
    const deadline = Date.now() + REACH_TIMEOUT_MS;
    let shownCode: string | null = null;
    for (;;) {
      const state = await send(connectApi.path, "GET", connectApi.endpoints.GET.data);
      if (state.isConnected) {
        break;
      }
      if (state.signIn) {
        if (state.signIn.code !== shownCode) {
          onSignIn(state.signIn);
          shownCode = state.signIn.code;
        }
      } else if (shownCode !== null) {
        throw new Error("Nobody signed in. Run `clanki connect` to try again.");
      } else if (state.account === "missing") {
        await send(connectAccountApi.path, "POST", connectAccountApi.endpoints.POST.data);
        continue;
      } else if (Date.now() > deadline) {
        throw new Error(
          "Connect cannot be reached. Check the internet connection, and run `clanki connect` to try again.",
        );
      }
      await sleep(CHECK_EVERY_MS);
    }
    return await send(pairingLinksApi.path, "POST", pairingLinksApi.endpoints.POST.data);
  } finally {
    await end();
  }
}

/** A session of the desktop kind, which the secret of this computer gives. */
async function openLocalSession(origin: string, secret: string) {
  const request = async (path: string, method: string, body?: object, cookie = "") => {
    const response = await fetch(`${origin}${path}`, {
      method,
      headers: { cookie, ...(body && { "content-type": "application/json" }) },
      ...(body && { body: JSON.stringify(body) }),
      redirect: "error",
    });
    const text = await response.text();
    if (!response.ok) {
      const failure = parseOrNull(apiFailureSchema, parseJsonRecord(text));
      throw new Error(failure?.error.message ?? `Clanki answered ${response.status}.`);
    }
    return { response, text };
  };

  const credential: Credential = { secret };
  const { response } = await request(sessionApi.path, "POST", credential);
  const cookie = response.headers.getSetCookie()[0]?.split(";")[0] ?? "";

  return {
    send: async <Data>(
      path: string,
      method: string,
      schema: Schema.Codec<Data, unknown>,
      body?: object,
    ): Promise<Data> => {
      const { text } = await request(path, method, body, cookie);
      const message = "Clanki gave an answer that this command cannot read.";
      return parseUnknown(apiSuccessSchema(schema), parseJsonRecord(text), message).data;
    },
    end: () => request(sessionApi.path, "DELETE", undefined, cookie),
  };
}
