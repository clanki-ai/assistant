/**
 * Lists the software that Clanki is built with. The build of the web app puts the list in a file of
 * its own, which the settings load when asked.
 */
import { join } from "node:path";

import type { License } from "@clanki/contracts/licenses";
import { describePackage, findDependency, findPackages, listLicenses } from "@clanki/licenses";

const repository = join(import.meta.dirname, "../..");
/** What ends up with a user: the pages, the server, and the desktop app around them. */
const SHIPPED = ["apps/web", "apps/server", "apps/desktop"];

export function collectLicenses(): License[] {
  // Only a tool to the desktop app's package, but the app is made of it.
  const electronFolder = findDependency(join(repository, "apps/desktop"), "electron");
  if (!electronFolder) {
    throw new Error("Electron is not installed.");
  }
  const electron = describePackage(electronFolder);
  return listLicenses([
    ...findPackages(SHIPPED.map((app) => join(repository, app))).map((folder) =>
      describePackage(folder),
    ),
    electron,
    {
      name: "Chromium and the other software in Electron",
      version: electron.version,
      license: null,
      notice:
        "The desktop app has their notices in the file LICENSES.chromium.html, in Contents/Resources inside Clanki.app.",
    },
  ]);
}
