import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { getDefaultConfig } from "expo/metro-config";

import { collectLicenses } from "./scripts/licenses.ts";

const config = getDefaultConfig(import.meta.dirname);

// Metro only takes modules from files, and lists those before it bundles.
const folder = join(import.meta.dirname, "build");
const licenses = join(folder, "licenses.json");
mkdirSync(folder, { recursive: true });
writeFileSync(licenses, JSON.stringify(collectLicenses()));

export default {
  ...config,
  resolver: {
    ...config.resolver,
    resolveRequest: (context, name, platform) =>
      name === "virtual:licenses"
        ? { type: "sourceFile", filePath: licenses }
        : context.resolveRequest(context, name, platform),
  },
} satisfies typeof config;
