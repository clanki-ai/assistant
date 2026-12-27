import { join } from "node:path";

const repository = join(import.meta.dirname, "../../..");
const server = join(repository, "apps/server");

type ServerLocation = {
  /** Runs `entry` in a process of its own. */
  host: string;
  /** Importing it resolves once the server listens, which `server-host.ts` relies on. */
  entry: string;
  webBuild: string;
};

/** In the installed app, `scripts/build.ts` has put the server in its resources. */
export function locateServer(resources: string | null): ServerLocation {
  if (resources === null) {
    return {
      host: join(import.meta.dirname, "server-host.ts"),
      entry: join(server, "bin/start.ts"),
      webBuild: join(repository, "apps/web/dist"),
    };
  }
  const packaged = join(resources, "server");
  return {
    host: join(packaged, "dist/server-host.mjs"),
    entry: join(packaged, "dist/desktop.mjs"),
    webBuild: join(packaged, "web"),
  };
}

export const devServerEntry = join(server, "bin/dev.ts");
