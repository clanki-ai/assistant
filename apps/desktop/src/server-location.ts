import { join } from "node:path";

/**
 * Where the server is. This is the only file that knows, so a move of the server, or a packaged
 * app that has it in its resources folder, changes nothing else.
 */
const repository = join(import.meta.dirname, "../../..");
const server = join(repository, "apps/server");

/** Serves the built app. Importing it resolves once the server listens. Needs `pnpm build`. */
export const serverEntry = join(server, "bin/start.ts");

/** Serves the source with hot reload. Runs in plain Node. */
export const devServerEntry = join(server, "bin/dev.ts");
