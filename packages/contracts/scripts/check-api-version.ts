import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as Schema from "effect/Schema";

import { parseJsonRecord, parseUnknown } from "../src/parse.ts";

/** Fails when the API differs from that of the last release, but has the same `API_VERSION`. */
const PACKAGE = "packages/contracts";
const root = join(import.meta.dirname, "../../..");
const MAX_OUTPUT = 64 * 1024 * 1024;

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: MAX_OUTPUT }).trim();

const apiSchema = Schema.Struct({
  version: Schema.Int,
  parts: Schema.Record(Schema.String, Schema.String),
});

function describeApi(folder: string) {
  const script = join(folder, "scripts/describe-api.ts");
  const text = execFileSync(process.execPath, [script], {
    encoding: "utf8",
    maxBuffer: MAX_OUTPUT,
  });
  return parseUnknown(apiSchema, parseJsonRecord(text), "The description of the API is unreadable");
}

function findRelease(): string {
  const tags = git("ls-remote", "--tags", "--refs", "--sort=-version:refname", "origin", "v*");
  const [, tag] = /refs\/tags\/(v\d+\.\d+\.\d+)$/m.exec(tags) ?? [];
  if (!tag) {
    throw new Error("There is no release to compare with.");
  }
  if (git("tag", "--list", tag) === "") {
    const isShallow = git("rev-parse", "--is-shallow-repository") === "true";
    const ref = `refs/tags/${tag}:refs/tags/${tag}`;
    git("fetch", "--quiet", "--no-tags", ...(isShallow ? ["--depth=1"] : []), "origin", ref);
  }
  return tag;
}

function describeRelease(tag: string) {
  const folder = mkdtempSync(join(tmpdir(), "clanki-api-"));
  try {
    const archive = execFileSync("git", ["archive", `${tag}:${PACKAGE}`], {
      cwd: root,
      maxBuffer: MAX_OUTPUT,
    });
    execFileSync("tar", ["-x", "-C", folder], { input: archive });
    // The same packages and script for both, so that only the sources can make a difference.
    symlinkSync(join(root, PACKAGE, "node_modules"), join(folder, "node_modules"));
    cpSync(join(import.meta.dirname, "describe-api.ts"), join(folder, "scripts/describe-api.ts"));
    return describeApi(folder);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

const tag = findRelease();
const released = describeRelease(tag);
const current = describeApi(join(root, PACKAGE));
const changes = [...new Set([...Object.keys(released.parts), ...Object.keys(current.parts)])]
  .filter((name) => released.parts[name] !== current.parts[name])
  .toSorted();
const isSame = released.version === current.version;

process.stdout.write(
  changes.length === 0
    ? `The API is that of ${tag}.\n`
    : `Changed in the API since ${tag}:\n${changes.map((name) => `  ${name}\n`).join("")}`,
);
if (isSame && changes.length > 0) {
  process.stderr.write(
    `\nRaise API_VERSION in ${PACKAGE}/src/api/schemas.ts to ${released.version + 1}. Without that, an app and a server that do not understand each other would not tell the user to update.\n`,
  );
  process.exit(1);
}
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `released=${isSame}\n`);
}
