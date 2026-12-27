/** Lists the software in the app. The bundler makes the module `virtual:licenses` of it. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import * as Schema from "effect/Schema";

import type { License } from "@clanki/contracts/licenses";
import { parseUnknown } from "@clanki/contracts/parse";
import { describePackage, findDependency, findPackages, listLicenses } from "@clanki/licenses";

const APP = join(import.meta.dirname, "..");

/** Packages that build the app, which others name as if the app had them. */
const BUILD_TOOLS = new Set([
  "@expo/cli",
  "@expo/code-signing-certificates",
  "@expo/config",
  "@expo/config-plugins",
  "@expo/devtools",
  "@expo/env",
  "@expo/fingerprint",
  "@expo/image-utils",
  "@expo/local-build-cache-provider",
  "@expo/metro",
  "@expo/metro-config",
  "@expo/plist",
  "@expo/require-utils",
  "@expo/schema-utils",
  "@expo/spawn-async",
  "@react-native/codegen",
  "@react-native/community-cli-plugin",
  "@react-native/gradle-plugin",
  "@react-native/metro-config",
  "babel-plugin-react-compiler",
  "babel-preset-expo",
  "expo-modules-autolinking",
  "expo-modules-cli",
  "hermes-compiler",
  "metro-source-map",
  "metro-symbolicate",
  "react-devtools-core",
  "typescript",
  "yargs",
]);

const isTool = (name: string) =>
  BUILD_TOOLS.has(name) || /^@types\/|^@babel\/(?!runtime$)/.test(name);

/** The bundler puts code of these in the app itself, so they count without what they need. */
const ADDED_BY_TOOLS = [
  { name: "@expo/cli", within: "expo" },
  { name: "@react-native/js-polyfills", within: "@react-native/metro-config" },
];

function findAddedByTools({ name, within }: (typeof ADDED_BY_TOOLS)[number]): License {
  const owner = findDependency(APP, within);
  const folder = owner && findDependency(owner, name);
  if (!folder) {
    throw new Error(`${name} is not installed within ${within}.`);
  }
  return describePackage(folder);
}

/**
 * Libraries inside the native code of a package, which that package does not name in a way that npm
 * knows. The folder `licenses` has the notice of each.
 */
const NATIVE_LIBRARIES = [
  { name: "boost", license: "BSL-1.0", within: "react-native" },
  { name: "double-conversion", license: "BSD-3-Clause", within: "react-native" },
  { name: "fast_float", license: "MIT", within: "react-native" },
  { name: "fmt", license: "MIT", within: "react-native" },
  { name: "folly", license: "Apache-2.0", within: "react-native" },
  { name: "glog", license: "BSD-3-Clause", within: "react-native" },
  { name: "Hermes", license: "MIT", within: "react-native" },
  { name: "SocketRocket", license: "BSD-3-Clause", within: "react-native" },
  { name: "ReachabilitySwift", license: "MIT", within: "expo-updates" },
  { name: "ZXingObjC", license: "Apache-2.0", within: "expo-camera" },
  { name: "SDWebImage", license: "MIT", within: "expo-image-manipulator" },
  { name: "SDWebImageWebPCoder", license: "MIT", within: "expo-image-manipulator" },
  { name: "libwebp", license: "BSD-3-Clause", within: "expo-image-manipulator" },
];

/** Where a package of Expo names the libraries that it brings already built. */
const prebuiltSchema = Schema.Struct({
  products: Schema.Array(
    Schema.Struct({
      spmPackages: Schema.optionalKey(Schema.Array(Schema.Struct({ productName: Schema.String }))),
    }),
  ),
});

function readPrebuiltLibraries(folder: string): string[] {
  const file = join(folder, "spm.config.json");
  if (!existsSync(file)) {
    return [];
  }
  const content: unknown = JSON.parse(readFileSync(file, "utf8"));
  const { products } = parseUnknown(prebuiltSchema, content, `${file} is not what Expo writes.`);
  return products.flatMap(({ spmPackages }) => spmPackages ?? []).map((made) => made.productName);
}

export function collectLicenses(): License[] {
  const packages = findPackages([APP], isTool).map((folder) => ({
    license: describePackage(folder),
    prebuilt: readPrebuiltLibraries(folder),
  }));
  for (const {
    license: { name },
    prebuilt,
  } of packages) {
    for (const library of prebuilt) {
      if (!NATIVE_LIBRARIES.some((known) => known.name === library && known.within === name)) {
        throw new Error(
          `${name} brings ${library}. Add its license to apps/mobile/scripts/licenses.ts.`,
        );
      }
    }
  }
  const native = NATIVE_LIBRARIES.map(({ name, license, within }) => {
    const owner = packages.find((candidate) => candidate.license.name === within)?.license;
    if (!owner) {
      throw new Error(`The app has no ${within} any more. Remove ${name} from licenses.ts.`);
    }
    const notice = readFileSync(join(APP, "licenses", `${name}.txt`), "utf8");
    return { name, version: `in ${within} ${owner.version}`, license, notice: notice.trim() };
  });
  return listLicenses([
    ...packages.map(({ license }) => license),
    ...ADDED_BY_TOOLS.map((added) => findAddedByTools(added)),
    ...native,
  ]);
}
