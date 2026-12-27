import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

import { easFor } from "./eas.ts";

const CHANNELS = ["development", "production"];

/** Sends the JavaScript of this checkout to the installed apps with the same runtime version. */
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { message: { type: "string" } },
});
const [channel] = positionals;
if (!channel || !CHANNELS.includes(channel)) {
  process.stderr.write(`Name the channel: ${CHANNELS.join(", ")}.\n`);
  process.exit(1);
}
const message =
  values.message ?? execFileSync("git", ["log", "-1", "--format=%s"], { encoding: "utf8" }).trim();

const eas = easFor(channel === "development" ? "development" : "release");
eas.requireAccount();
const target = ["--channel", channel, "--environment", channel, "--platform", "ios"];
eas.run("Publishing", ["update", ...target, "--message", message]);
