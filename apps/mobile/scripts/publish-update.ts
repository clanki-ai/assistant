import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

import { easFor } from "./eas.ts";

const CHANNELS = ["development", "production"];

/**
 * Sends the JavaScript of this checkout to the installed apps with the same runtime version. All
 * channels get the same bundle: how a release differs is in the app config, which EAS reads each time.
 */
const { positionals: channels, values } = parseArgs({
  allowPositionals: true,
  options: { message: { type: "string" } },
});
if (channels.length === 0 || channels.some((channel) => !CHANNELS.includes(channel))) {
  process.stderr.write(`Name one or more channels: ${CHANNELS.join(", ")}.\n`);
  process.exit(1);
}
const message =
  values.message ?? execFileSync("git", ["log", "-1", "--format=%s"], { encoding: "utf8" }).trim();

for (const [index, channel] of channels.entries()) {
  const eas = easFor(channel === "development" ? "development" : "release");
  eas.requireAccount();
  const target = ["--channel", channel, "--environment", channel, "--platform", "ios"];
  // It takes the bundle that the first one left in `dist`.
  const reuse = index === 0 ? [] : ["--skip-bundler"];
  eas.run("Publishing", ["update", ...target, ...reuse, "--message", message]);
}
