import { join } from "node:path";

/**
 * Where the server is. This is the only file that knows, so a move of the server, or a packaged
 * app that has it in its resources folder, changes nothing else.
 */
const repository = join(import.meta.dirname, "../../..");
const web = join(repository, "apps/web");

/** Serves the built app. Importing it resolves once the server listens. Needs `pnpm build`. */
export const serverEntry = join(web, "bin/start.mjs");

/** Serves the source with hot reload. Runs in plain Node, from its own folder. */
export const devServer = {
  command: [join(web, "node_modules/vite-plus/bin/vp"), "dev"],
  cwd: web,
};

/** The Clanki home of a checkout, so that nothing run from source touches `~/.clanki`. */
export const checkoutHome = join(repository, ".data/desktop");
