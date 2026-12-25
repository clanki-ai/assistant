import { existsSync } from "node:fs";

import { loadCheckoutHome } from "@clanki/home";

import { getConfig } from "../src/config/index.ts";
import { AI_PROVIDER_NAMES, createAiProvider } from "../src/lib/ai/providers/index.ts";

/** Signs the app in to its AI provider: `ai.ts <sign-in|sign-out|status> [provider]`. */
async function main() {
  if (existsSync(".env")) {
    process.loadEnvFile(".env");
  }
  loadCheckoutHome();

  const command = process.argv.at(2);
  const requested = process.argv.at(3);
  const { ai, dataDir } = getConfig();
  const name = requested ?? ai.provider ?? AI_PROVIDER_NAMES.join();
  const provider = createAiProvider(name, { dataDirectory: dataDir });
  if (!provider) {
    throw new Error(`Unknown AI provider "${name}". Choose from: ${AI_PROVIDER_NAMES.join(", ")}.`);
  }

  if (command === "sign-in") {
    await provider.signIn({
      onUrl: (url) =>
        console.info(`Open this page to sign in to ${provider.displayName}:\n\n${url}\n`),
    });
    if (ai.provider !== name) {
      console.info(`Set AI_PROVIDER=${name} in .env and restart the app to use it.`);
    }
  } else if (command === "sign-out") {
    await provider.signOut();
  } else if (command !== "status") {
    throw new Error("Use sign-in, sign-out or status.");
  }

  const status = await provider.status();
  if (status.state === "signed-out") {
    console.info(`${provider.displayName}: signed out. ${status.message}`);
    return;
  }
  const account = status.account ? ` as ${status.account}` : "";
  const expiry = status.expiresAt ? ` until ${status.expiresAt.toLocaleDateString()}` : "";
  console.info(`${provider.displayName}: signed in${account}${expiry}.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
