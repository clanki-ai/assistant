/**
 * Finds the packages that an app is built with, and the notice that each asks to be passed on. Only
 * builds use this. Each app adds what does not come from npm.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

import * as Schema from "effect/Schema";

import type { License } from "@clanki/contracts/licenses";
import { parseUnknown } from "@clanki/contracts/parse";

const licenseName = Schema.Struct({ type: Schema.optionalKey(Schema.String) });
const dependencyVersions = Schema.optionalKey(Schema.Record(Schema.String, Schema.String));
const manifestSchema = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  version: Schema.optionalKey(Schema.String),
  private: Schema.optionalKey(Schema.Boolean),
  license: Schema.optionalKey(Schema.Union([Schema.String, licenseName])),
  licenses: Schema.optionalKey(Schema.Array(licenseName)),
  dependencies: dependencyVersions,
  optionalDependencies: dependencyVersions,
  peerDependencies: dependencyVersions,
  /** Some packages name a peer only here. */
  peerDependenciesMeta: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});
type Manifest = typeof manifestSchema.Type;

const NOTICE_FILE = /^(licen[sc]e|copying|notice)/i;

function readManifest(folder: string): Manifest {
  const file = join(folder, "package.json");
  const manifest: unknown = JSON.parse(readFileSync(file, "utf8"));
  return parseUnknown(manifestSchema, manifest, `${file} is not what a package has.`);
}

/** As Node finds it: in `node_modules` of the folder, or of one above it. */
export function findDependency(from: string, name: string): string | null {
  for (let folder = from; ; folder = dirname(folder)) {
    const found = join(folder, "node_modules", name);
    if (existsSync(join(found, "package.json"))) {
      return realpathSync(found);
    }
    if (folder === dirname(folder)) {
      return null;
    }
  }
}

function readLicenseName({ license, licenses }: Manifest): string | null {
  if (typeof license === "string") {
    return license;
  }
  const names = [license, ...(licenses ?? [])].flatMap((entry) => entry?.type ?? []);
  return names.length > 0 ? names.join(" OR ") : null;
}

function readNotice(folder: string): string | null {
  const texts = readdirSync(folder, { withFileTypes: true })
    .filter((file) => file.isFile() && NOTICE_FILE.test(file.name))
    .map((file) => file.name)
    .toSorted()
    .map((file) => readFileSync(join(folder, file), "utf8").trim());
  return texts.length > 0 ? texts.join("\n\n") : null;
}

export function describePackage(folder: string): License {
  const manifest = readManifest(folder);
  const { name, version } = manifest;
  if (!name || !version) {
    throw new Error(`${folder} has no name or version.`);
  }
  const entry = { name, version, license: readLicenseName(manifest), notice: readNotice(folder) };
  if (entry.license === null && entry.notice === null) {
    throw new Error(`${name} ${version} names no license. Find it and add it to the list.`);
  }
  return entry;
}

/**
 * The folders of all packages that these apps need, without the private ones. Skips the packages
 * that `isTool` names, with what only they need.
 */
export function findPackages(
  apps: readonly string[],
  isTool: (name: string) => boolean = () => false,
): string[] {
  const seen = new Set<string>();
  const found: string[] = [];
  const visit = (folder: string) => {
    if (seen.has(folder)) {
      return;
    }
    seen.add(folder);
    const manifest = readManifest(folder);
    if (!manifest.private) {
      found.push(folder);
    }
    const required = Object.keys(manifest.dependencies ?? {});
    // Installed only for some systems, or only when something else brings them.
    const possible = {
      ...manifest.optionalDependencies,
      ...manifest.peerDependencies,
      ...manifest.peerDependenciesMeta,
    };
    for (const name of new Set([...required, ...Object.keys(possible)])) {
      if (isTool(name)) {
        continue;
      }
      const dependency = findDependency(folder, name);
      if (dependency) {
        visit(dependency);
      } else if (required.includes(name) && !(name in possible)) {
        throw new Error(`${name}, which ${manifest.name} needs, is not installed.`);
      }
    }
  };
  for (const app of apps) {
    visit(realpathSync(app));
  }
  return found;
}

/** Sorted by name, each package once. */
export function listLicenses(licenses: readonly License[]): License[] {
  const unique = new Map(licenses.map((entry) => [`${entry.name}@${entry.version}`, entry]));
  return [...unique.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}
