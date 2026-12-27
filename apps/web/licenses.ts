/**
 * Lists the packages that Clanki is built with, with the notice that each asks to be passed on. The
 * build of the web app puts the list in a file of its own, which the settings load when asked.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

import * as Schema from "effect/Schema";

import { parseUnknown } from "@clanki/contracts/parse";

import type { License } from "./src/lib/licenses.ts";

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

const repository = join(import.meta.dirname, "../..");
/** What ends up with a user: the pages, the server, and the desktop app around them. */
const SHIPPED = ["apps/web", "apps/server", "apps/desktop"];
const NOTICE_FILE = /^(licen[sc]e|copying|notice)/i;

function readManifest(folder: string): Manifest {
  const file = join(folder, "package.json");
  const manifest: unknown = JSON.parse(readFileSync(file, "utf8"));
  return parseUnknown(manifestSchema, manifest, `${file} is not what a package has.`);
}

/** As Node finds it: in `node_modules` of the folder, or of one above it. */
function findDependency(from: string, name: string): string | null {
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

function describe(folder: string, manifest: Manifest): License {
  const { name, version } = manifest;
  if (!name || !version) {
    throw new Error(`${folder} has no name or version.`);
  }
  const entry = { name, version, license: readLicenseName(manifest), notice: readNotice(folder) };
  if (entry.license === null && entry.notice === null) {
    throw new Error(`${name} ${version} names no license. Find it and add it to licenses.ts.`);
  }
  return entry;
}

export function collectLicenses(): License[] {
  const seen = new Set<string>();
  const found: License[] = [];
  const visit = (folder: string) => {
    if (seen.has(folder)) {
      return;
    }
    seen.add(folder);
    const manifest = readManifest(folder);
    if (!manifest.private) {
      found.push(describe(folder, manifest));
    }
    const required = Object.keys(manifest.dependencies ?? {});
    // Installed only for some systems, or only when something else brings them.
    const possible = {
      ...manifest.optionalDependencies,
      ...manifest.peerDependencies,
      ...manifest.peerDependenciesMeta,
    };
    for (const name of new Set([...required, ...Object.keys(possible)])) {
      const dependency = findDependency(folder, name);
      if (dependency) {
        visit(dependency);
      } else if (required.includes(name) && !(name in possible)) {
        throw new Error(`${name}, which ${manifest.name} needs, is not installed.`);
      }
    }
  };
  for (const folder of SHIPPED) {
    visit(realpathSync(join(repository, folder)));
  }

  // Only a tool to the desktop app's package, but the app is made of it.
  const electron = findDependency(join(repository, "apps/desktop"), "electron");
  if (!electron) {
    throw new Error("Electron is not installed.");
  }
  const { version } = describe(electron, readManifest(electron));
  found.push(describe(electron, readManifest(electron)), {
    name: "Chromium and the other software in Electron",
    version,
    license: null,
    notice:
      "The desktop app has their notices in the file LICENSES.chromium.html, in Contents/Resources inside Clanki.app.",
  });

  const unique = new Map(found.map((entry) => [`${entry.name}@${entry.version}`, entry]));
  return [...unique.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}
