import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { app, BrowserWindow, dialog, Menu, session, shell } from "electron";

import { parseEnvironment } from "./environment.ts";
import { stayHidden } from "./hidden.ts";
import { getMenuTemplate } from "./menu.ts";
import { loadOrPickPort } from "./port.ts";
import {
  blockNameLookups,
  cutOff,
  secureNavigation,
  secureSession,
  webPreferences,
} from "./security.ts";
import { keepAccess } from "./access.ts";
import { readLastLines, startServer, type Server } from "./server.ts";
import { log } from "@clanki/contracts/log";
import { answerTailscaleRequest, createTailscaleSwitch } from "./tailscale.ts";

// Before anything can fail, also reading the environment.
if (process.env.CLANKI_DESKTOP_HIDDEN === "1") {
  stayHidden(app);
}
const { home, profile, hidden, devServerUrl } = parseEnvironment(process.env, app.isPackaged);
const logFile = join(home, "logs", "desktop-server.log");

let window: BrowserWindow | undefined;
let server: Server | undefined;
let tailscale: ReturnType<typeof createTailscaleSwitch> | undefined;
let origin: string | undefined;
let quitting = false;
let failing = false;

/** As tall as the top bar of the page, which centers the window buttons in it. */
const TITLE_BAR_HEIGHT = 48;
/** The space above the window buttons, which are 14 high, also used to the left of them. */
const WINDOW_BUTTONS_INSET = (TITLE_BAR_HEIGHT - 14) / 2;

function openWindow(): void {
  if (!origin) {
    // Still starting.
    return;
  }
  if (window) {
    if (!hidden) {
      if (window.isMinimized()) {
        window.restore();
      }
      window.show();
      window.focus();
    }
    return;
  }

  window = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 360,
    minHeight: 480,
    title: "Clanki",
    show: false,
    autoHideMenuBar: true,
    // The page fills the whole window. `styles.css` keeps the space of the window buttons free.
    ...(process.platform === "darwin"
      ? {
          titleBarStyle: "hidden",
          titleBarOverlay: { height: TITLE_BAR_HEIGHT },
          trafficLightPosition: { x: WINDOW_BUTTONS_INSET, y: WINDOW_BUTTONS_INSET },
        }
      : {}),
    // Without offscreen rendering, Linux does not draw a hidden window and screenshots of it hang.
    webPreferences: { ...webPreferences, offscreen: hidden },
  });
  if (!hidden) {
    window.once("ready-to-show", () => window?.show());
  }
  window.once("closed", () => {
    window = undefined;
  });
  showStartPage();
}

function showStartPage(): void {
  if (origin) {
    window?.loadURL(origin).catch((error: unknown) => log.error(error));
  }
}

function openExternal(url: string): void {
  if (hidden) {
    log.info(`Not opened: ${url}`);
    return;
  }
  shell.openExternal(url).catch((error: unknown) => log.error(error));
}

/** Says what went wrong and where to read more, then quits. */
async function fail(message: string, reason: string): Promise<void> {
  if (failing || quitting) {
    return;
  }
  failing = true;
  const detail = `${reason}\n\nLog: ${logFile}`;
  log.error(`${message}\n\n${detail}`);

  if (!hidden) {
    const { response } = await dialog.showMessageBox({
      type: "error",
      message,
      detail,
      buttons: ["Quit", "Show log"],
    });
    if (response === 1) {
      shell.showItemInFolder(logFile);
    }
  }
  await quitServer();
  app.exit(1);
}

/** Ends what the window and the app send first: once the server is gone, its port is anyone's. */
async function quitServer(): Promise<void> {
  quitting = true;
  cutOff(session.defaultSession);
  await tailscale?.release();
  await server?.stop();
}

/** Returns the address to show. */
async function startOwnServer(): Promise<string> {
  const port = await loadOrPickPort(join(app.getPath("userData"), "server-port"));
  const { flip, release } = createTailscaleSwitch({
    file: join(app.getPath("userData"), "tailscale.json"),
    port,
    env: process.env,
    // Agents and CI run it hidden, and must not change the network of the owner.
    ...(hidden ? { programs: [] } : {}),
  });
  tailscale = { flip, release };
  const started = await startServer({
    home,
    port,
    logFile,
    answer: (message) => answerTailscaleRequest(message, flip),
  });
  server = started;
  void started.exited.then(() => {
    cutOff(session.defaultSession);
    if (!quitting) {
      void release();
      void fail(
        "Clanki stopped unexpectedly",
        `Start it again to continue. The last thing its server reported:\n\n${readLastLines(logFile)}`,
      );
    }
  });
  return started.origin;
}

async function start(): Promise<void> {
  Menu.setApplicationMenu(Menu.buildFromTemplate(getMenuTemplate(app.isPackaged)));
  let address: string;
  try {
    address = devServerUrl ? new URL(devServerUrl).origin : await startOwnServer();
    await secureSession(session.defaultSession, address);
    await keepAccess({
      session: session.defaultSession,
      origin: address,
      home,
      isServerRunning: () => !quitting && (server?.isRunning() ?? devServerUrl !== null),
      onRenewed: showStartPage,
      onFailed: (reason) => void fail("Clanki could not open your data", reason),
    });
  } catch (error) {
    await fail("Clanki could not start", error instanceof Error ? error.message : String(error));
    return;
  }
  secureNavigation(app, address, openExternal);
  // Only now, because a click on the Dock opens a window as soon as this is known.
  origin = address;
  openWindow();
}

app.setAboutPanelOptions({
  applicationName: "Clanki",
  // From source, Electron takes its own version for the app's.
  applicationVersion: app.isPackaged ? app.getVersion() : "from source",
  version: `Electron ${process.versions.electron}`,
});
mkdirSync(home, { recursive: true, mode: 0o700 });
if (profile) {
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  app.setPath("userData", profile);
}
app.enableSandbox();
blockNameLookups(app);

// The lock belongs to the profile, so copies with their own home run next to each other.
if (app.requestSingleInstanceLock()) {
  app.on("second-instance", openWindow);
  app.on("activate", openWindow);
  app.on("window-all-closed", () => {
    // On macOS an app keeps running without windows, and so do the automations.
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
  app.on("will-quit", (event) => {
    if (server && !quitting) {
      event.preventDefault();
      void quitServer().then(() => app.exit(0));
    }
  });
  // Not awaited: Electron gets ready only after this file has run.
  void app.whenReady().then(start);
} else {
  app.quit();
}
