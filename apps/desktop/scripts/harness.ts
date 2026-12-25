import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { _electron, type ElectronApplication, type Page } from "playwright-core";

import { appDirectory, getElectronPath } from "./electron.ts";

export type Desktop = {
  app: ElectronApplication;
  page: Page;
  /** Everything this copy stores: `data/`, `logs/` and `desktop-profile/`. */
  home: string;
  /** Saves a picture of the page and returns its path. */
  screenshot: (name: string) => Promise<string>;
};

/**
 * Starts the built desktop app off screen, with its own empty data unless `home` says otherwise.
 * It ignores AI and Google settings of the caller, so nothing reaches a real service.
 */
export async function launchDesktop({
  home = mkdtempSync(join(tmpdir(), "clanki-desktop-")),
  visible = false,
} = {}): Promise<Desktop> {
  const { CLANKI_DESKTOP_DEV_SERVER: _unused, ...env } = process.env;
  const app = await _electron.launch({
    executablePath: getElectronPath(),
    args: [appDirectory],
    env: {
      ...env,
      CLANKI_HOME: home,
      CLANKI_DESKTOP_HIDDEN: visible ? "" : "1",
      AI_PROVIDER: "",
      GOOGLE_CLIENT_ID: "",
      SENTRY_DSN: "",
    },
  });
  const page = await app.firstWindow();
  await page.waitForLoadState();

  const directory = join(home, "screenshots");
  mkdirSync(directory, { recursive: true });
  const screenshot = async (name: string) => {
    const path = join(directory, `${name}.png`);
    await page.screenshot({ path });
    return path;
  };
  return { app, page, home, screenshot };
}

/** Starts the app again for a home where it runs already. Fails unless the second one quits. */
export function launchAgain(home: string, visible: boolean): void {
  execFileSync(getElectronPath(), [appDirectory], {
    env: { ...process.env, CLANKI_HOME: home, CLANKI_DESKTOP_HIDDEN: visible ? "" : "1" },
    timeout: 20_000,
  });
}

/** Fills in the form that an empty data directory shows. */
export async function createAccount(page: Page): Promise<void> {
  // The form works once the page's scripts have run, which nothing on the page shows.
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Name").fill("Agent");
  await page.getByLabel("Email").fill("agent@local.test");
  await page.getByLabel("Password").fill("agent-password");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL((url) => url.pathname === "/");
}

/** Sends a request from the page itself, with its session and origin. Fails unless it succeeds. */
export async function post(page: Page, path: string, body: unknown): Promise<void> {
  const result = await page.evaluate(
    async ([url, json]) => {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: json,
      });
      return { ok: response.ok, status: response.status, text: await response.text() };
    },
    [path, JSON.stringify(body)] as const,
  );
  if (!result.ok) {
    throw new Error(`POST ${path} answered ${result.status}: ${result.text}`);
  }
}
