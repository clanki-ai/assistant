import { join } from "node:path";

import { AgentAdapter } from "../agent-adapter.ts";
import { AiSignInRequiredError, type AiProvider } from "../types.ts";
import { createGrokRunner, FIRST_GROK_MODEL, SIGN_IN_HINT } from "./run.ts";

const loadSdk = () => import("./sdk.ts");

/**
 * Grok through Grok Build's agent SDK, on the user's own plan.
 * The sign-in belongs to this app: it is separate from other apps on the machine.
 */
export function createGrokProvider(options: {
  /** Where the SDK keeps this app's sign-in. */
  dataDirectory: string;
}): AiProvider {
  const openCredentials = async () => {
    const sdk = await loadSdk();
    return new sdk.FileCredentialStore(join(options.dataDirectory, "grok", "auth.json"));
  };

  const getApiKey = async () => {
    const credentials = await (await openCredentials()).load();
    if (!credentials) {
      throw new AiSignInRequiredError(`Grok is not signed in. ${SIGN_IN_HINT}`);
    }
    if (credentials.apiKeyExpiresAtMs && credentials.apiKeyExpiresAtMs <= Date.now()) {
      throw new AiSignInRequiredError(`The Grok sign-in expired. ${SIGN_IN_HINT}`);
    }
    return credentials.apiKey;
  };

  return {
    displayName: "Grok",
    defaultModels: { chat: FIRST_GROK_MODEL, automation: FIRST_GROK_MODEL },
    createTextAdapter: (model) =>
      new AgentAdapter({
        name: "grok",
        model,
        run: createGrokRunner({ loadSdk, getApiKey, model }),
      }),
    async status() {
      const sdk = await loadSdk();
      const status = await sdk.auth.status({ store: await openCredentials() });
      const expired =
        status.status === "logged-in" && (status.apiKeyExpiresAtMs ?? Infinity) <= Date.now();
      if (status.status === "logged-out" || expired) {
        return { state: "signed-out", message: SIGN_IN_HINT };
      }
      return {
        state: "signed-in",
        ...(status.email ? { account: status.email } : {}),
        ...(status.apiKeyExpiresAtMs ? { expiresAt: new Date(status.apiKeyExpiresAtMs) } : {}),
      };
    },
    async signIn({ onUrl, signal }) {
      const sdk = await loadSdk();
      await sdk.auth.login({
        store: await openCredentials(),
        openBrowser: false,
        onLoginUrl: onUrl,
        apiKeyName: "Clanki",
        ...(signal ? { signal } : {}),
      });
    },
    async signOut() {
      const sdk = await loadSdk();
      await sdk.auth.logout({ store: await openCredentials() });
    },
  };
}
