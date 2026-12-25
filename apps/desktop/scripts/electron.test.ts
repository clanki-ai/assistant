import { execFile } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { expect, it } from "vite-plus/test";

// oxlint-disable-next-line typescript/strict-void-return -- `execFile` has its own promise version
const run = promisify(execFile);

it.runIf(process.platform === "darwin")(
  "copies the app once for runs that start together",
  async () => {
    const directory = mkdtempSync(join(tmpdir(), "clanki-bundle-"));
    const contents = join(directory, "Electron.app/Contents");
    mkdirSync(join(contents, "MacOS"), { recursive: true });
    cpSync(
      "/System/Library/CoreServices/Finder.app/Contents/Info.plist",
      join(contents, "Info.plist"),
    );
    const program = join(contents, "MacOS/Electron");
    writeFileSync(program, "");

    const script = `import { getNamedCopy } from ${JSON.stringify(join(import.meta.dirname, "electron.ts"))};
    console.log(getNamedCopy(${JSON.stringify(program)}, true));`;
    const runs = Array.from({ length: 6 }, () =>
      run(process.execPath, ["--input-type=module", "--eval", script]),
    );

    const paths = (await Promise.all(runs)).map(({ stdout }) => stdout.trim());
    expect(new Set(paths)).toStrictEqual(
      new Set([program.replace("Electron.app", "Clanki-hidden.app")]),
    );
    expect(readdirSync(directory).toSorted()).toStrictEqual(["Clanki-hidden.app", "Electron.app"]);
  },
);
