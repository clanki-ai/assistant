import { join } from "node:path";

import { hostFile } from "@clanki/server-process";

const repository = join(import.meta.dirname, "../../..");
const server = join(repository, "apps/server");

type ServerLocation = {
  /** Runs `entry` in a process of its own. */
  host: string;
  /** Importing it resolves once the server listens, which `host.ts` of `@clanki/server-process` relies on. */
  entry: string;
  webBuild: string;
};

/** In the installed app, `scripts/build.ts` has put the server in its resources. */
export function locateServer(resources: string | null): ServerLocation {
  if (resources === null) {
    return {
      host: hostFile,
      entry: join(server, "bin/start.ts"),
      webBuild: join(repository, "apps/web/dist"),
    };
  }
  const packaged = join(resources, "server");
  return {
    host: join(packaged, "dist/host.mjs"),
    entry: join(packaged, "dist/installed.mjs"),
    webBuild: join(packaged, "web"),
  };
}

export const devServerEntry = join(server, "bin/dev.ts");
