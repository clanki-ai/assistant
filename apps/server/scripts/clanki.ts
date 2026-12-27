import { existsSync } from "node:fs";

import { loadCheckoutHome } from "@clanki/home";

import { printLink } from "../bin/print-link.ts";

async function main() {
  const [command, option, ...rest] = process.argv.slice(2);
  const isForConnect = option === "--connect";
  if (command !== "link" || (option !== undefined && !isForConnect) || rest.length > 0) {
    throw new Error("Usage: pnpm clanki link [--connect]");
  }
  if (existsSync(".env")) {
    process.loadEnvFile(".env");
  }
  loadCheckoutHome();
  await printLink({ isForConnect });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
