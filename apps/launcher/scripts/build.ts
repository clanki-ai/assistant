/**
 * Builds the server on its own in `dist/server`, for the platform that this runs on: an archive with
 * Node and everything else it needs, a smaller one for who has that Node already, and their checksums. Nothing here publishes:
 * `.github/workflows/server-release.yml` adds the files to a release.
 */
import { createHash } from "node:crypto";
import { chmodSync, cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { buildServer, bundle, run } from "@clanki/bundle";

const launcher = dirname(import.meta.dirname);
const output = join(launcher, "../../dist/server");
/** A release passes its tag on, and a pull request passes nothing in it. */
const tag = process.env.CLANKI_VERSION;
const version = tag ? tag.replace(/^v/, "") : "0.0.0";
const folder = join(output, version);
const name = `clanki-server-${process.platform}-${process.arch}`;

const COMMAND = `#!/bin/sh
here="$(dirname "$(readlink -f "$0")")"
exec "$here/node" "$here/launcher/cli.mjs" "$@"
`;

rmSync(output, { recursive: true, force: true });
await Promise.all([
  buildServer(join(folder, "server")),
  bundle(launcher, { launcher: "src/launcher.ts", cli: "src/cli.ts" }, join(folder, "launcher")),
]);
if (process.platform === "darwin") {
  // Its name is the one that macOS shows in its settings for the menu bar.
  const program = join(folder, "launcher/Clanki");
  const target = `${process.arch}-apple-macos14.0`;
  await run("swiftc", ["-O", "-target", target, "-o", program, "src/menu-bar.swift"], launcher);
}
// The one that runs this, which pnpm downloaded in the version that we test.
cpSync(process.execPath, join(folder, "node"));
cpSync(join(dirname(process.execPath), "../LICENSE"), join(folder, "LICENSE.node"));
cpSync(join(launcher, "install.sh"), join(folder, "launcher/install.sh"));
writeFileSync(join(folder, "clanki"), COMMAND);
chmodSync(join(folder, "clanki"), 0o755);

async function pack(archive: string, ...options: string[]) {
  await run("tar", [...options, "-czf", archive, version], output, { COPYFILE_DISABLE: "1" });
  const hash = createHash("sha256")
    .update(readFileSync(join(output, archive)))
    .digest("hex");
  writeFileSync(join(output, `${archive}.sha256`), `${hash}  ${archive}\n`);
}
// `install.sh` finds the smaller one by the version of the Node that it has.
await Promise.all([
  pack(`${name}.tar.gz`),
  pack(`${name}-without-node-${process.version}.tar.gz`, `--exclude=${version}/node`),
]);
cpSync(join(launcher, "install.sh"), join(output, "install.sh"));
console.info(join(output, `${name}.tar.gz`));
