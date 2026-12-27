import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { LINK_LIFETIME_MINUTES } from "./auth/links.ts";

type Computer = {
  platform: NodeJS.Platform;
  hasTerminal: boolean;
  env: Record<string, string | undefined>;
};

/** Over SSH, it would open on the screen of the other computer. */
export function canOpenBrowser({ platform, hasTerminal, env }: Computer): boolean {
  if (!hasTerminal || env.SSH_CONNECTION) {
    return false;
  }
  return (
    platform === "darwin" ||
    platform === "win32" ||
    Boolean(env.DISPLAY) ||
    Boolean(env.WAYLAND_DISPLAY)
  );
}

function getOpener(platform: NodeJS.Platform): [command: string, ...args: string[]] {
  if (platform === "darwin") {
    return ["open"];
  }
  return platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler"] : ["xdg-open"];
}

/**
 * Gives the browser a file that leads to the link, because every user of the computer can see the
 * arguments of a program. A file that stays behind, after a crash, is harmless: a start deletes the
 * links of the previous run.
 */
export function openBrowser(link: string, dataDir: string): void {
  const file = join(dataDir, "open-browser.html");
  const remove = () => rmSync(file, { force: true });
  remove();
  writeFileSync(file, `<!doctype html><meta http-equiv="refresh" content="0;url=${link}">\n`, {
    flag: "wx",
    mode: 0o600,
  });
  // Nothing tells when the browser has read it, so it stays for as long as the link can work.
  setTimeout(remove, LINK_LIFETIME_MINUTES * 60_000).unref();
  process.once("exit", remove);

  const [command, ...args] = getOpener(process.platform);
  const child = spawn(command, [...args, file], { detached: true, stdio: "ignore" });
  // The terminal shows a link too, for a computer without this program.
  child.on("error", () => undefined);
  child.unref();
}
