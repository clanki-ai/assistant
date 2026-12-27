import { join } from "node:path";

const repository = join(import.meta.dirname, "../../..");
const server = join(repository, "apps/server");

/** Importing it resolves once the server listens, which `server-host.ts` relies on. */
export const serverEntry = join(server, "bin/start.ts");

export const webBuild = join(repository, "apps/web/dist");

export const devServerEntry = join(server, "bin/dev.ts");
