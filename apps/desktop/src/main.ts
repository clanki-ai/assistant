import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { inspect } from "node:util";

import {
  app,
  BrowserWindow,
  type BrowserWindowConstructorOptions,
  dialog,
  Menu,
  powerMonitor,
  protocol,
  type Session,
  session,
  shell,
} from "electron";
import electronUpdater from "electron-updater";

import type { PairingLink } from "@clanki/client/pairing-link";
import {
  DESKTOP_APP_ORIGIN,
  desktopAppUpdateApi,
  desktopConnectionApi,
  desktopServerChoiceApi,
  lookForAppUpdateApi,
} from "@clanki/contracts/api/desktop";
import type { DesktopUpdate } from "@clanki/contracts/api/desktop-update";

import { registerAppScheme, serveApp, serveLocalPage } from "./app-protocol.ts";
import { createConnection, type Problem } from "./connection.ts";
import { parseEnvironment } from "./environment.ts";
import { stayHidden } from "./hidden.ts";
import { hasInstalledServer, installServer, startInstalledServer } from "./installed-server.ts";
import { getMenuTemplate } from "./menu.ts";
import { findLink, isConnectLink } from "./pairing-link.ts";
import { createRelaySocket } from "./relay-socket.ts";
import { blockNameLookups, secureNavigation, secureSession, webPreferences } from "./security.ts";
import { keepAccess } from "./access.ts";
import { createSetup } from "./setup.ts";
import { log } from "@clanki/contracts/log";
import { type Updates, watchForUpdates } from "./updates.ts";
import { createVault, hasKeychain } from "./vault.ts";

// Before anything can fail, also reading the environment.
if (process.env.CLANKI_DESKTOP_HIDDEN === "1") {
  stayHidden(app);
}
const { home, profile, hidden, sourceServer, updateFeed } = parseEnvironment(
  process.env,
  app.isPackaged,
);
const logFile = join(home, "logs", "desktop.log");
const { webBuild, installScript } = app.isPackaged
  ? {
      webBuild: join(process.resourcesPath, "web"),
      installScript: join(process.resourcesPath, "install.sh"),
    }
  : {
      webBuild: join(import.meta.dirname, "../../web/dist"),
      installScript: join(import.meta.dirname, "../../launcher/install.sh"),
    };
mkdirSync(home, { recursive: true, mode: 0o700 });
mkdirSync(profile, { recursive: true, mode: 0o700 });
app.setPath("userData", profile);

/** What the window shows: the server on this computer, or the one on another computer. */
type Source = { origin: string; session: Session };

let window: BrowserWindow | undefined;
/** Small, for choosing a server. */
let setupWindow: BrowserWindow | undefined;
let source: Source | undefined;
/** Why there is no source while the app is connected to another computer. */
let problem: Problem | null = null;
/** At the first start, until the user chose where Clanki runs. */
let isUndecided = false;
/** That opened the app, for the setup window. */
let openedLink: string | null = findLink(process.argv) ?? null;
let hasStarted = false;
let isSwitching = false;
/** Only an installed app has them. */
let updates: Updates | null = null;
let failing = false;

/** That of the top bar of the page. */
const TITLE_BAR_HEIGHT = 48;
/** The window buttons are 14 high. */
const WINDOW_BUTTONS_INSET = (TITLE_BAR_HEIGHT - 14) / 2;
/** Of Chromium, when the server has stopped. */
const CONNECTION_REFUSED = -102;

function createWindow(
  { origin, session: windowSession }: Source,
  options: BrowserWindowConstructorOptions,
): BrowserWindow {
  const created = new BrowserWindow({
    title: "Clanki",
    show: false,
    autoHideMenuBar: true,
    ...options,
    // Without offscreen rendering, Linux does not draw a hidden window and screenshots of it hang.
    webPreferences: { ...webPreferences, session: windowSession, offscreen: hidden },
  });
  if (!hidden) {
    created.once("ready-to-show", () => created.show());
  }
  load(created, origin);
  return created;
}

function load(target: BrowserWindow | undefined, url: string): void {
  target?.loadURL(url).catch((error: unknown) => log.error(error));
}

function focus(target: BrowserWindow): void {
  if (hidden) {
    return;
  }
  if (target.isMinimized()) {
    target.restore();
  }
  target.show();
  target.focus();
}

function openWindow(): void {
  const open = window ?? setupWindow;
  if (open) {
    focus(open);
    return;
  }
  if (!source) {
    if (problem || isUndecided) {
      openSetup();
    }
    return;
  }
  const created = createWindow(source, {
    width: 1200,
    height: 800,
    minWidth: 360,
    minHeight: 480,
    // `styles.css` keeps the space of the window buttons free.
    ...(process.platform === "darwin"
      ? {
          titleBarStyle: "hidden",
          titleBarOverlay: { height: TITLE_BAR_HEIGHT },
          trafficLightPosition: { x: WINDOW_BUTTONS_INSET, y: WINDOW_BUTTONS_INSET },
        }
      : {}),
  });
  window = created;
  if (source.origin !== DESKTOP_APP_ORIGIN && !sourceServer) {
    created.webContents.on("did-fail-load", (_event, code, _reason, _url, isMainFrame) => {
      if (code === CONNECTION_REFUSED && isMainFrame && !isSwitching) {
        void openChosenServer();
      }
    });
  }
  created.once("closed", () => {
    if (window === created) {
      window = undefined;
    }
  });
}

/** The page asks for the link and the problem when it loads. */
function openSetup(): void {
  const url = `${DESKTOP_APP_ORIGIN}/choose-server`;
  if (setupWindow) {
    load(setupWindow, url);
    focus(setupWindow);
    return;
  }
  setupWindow = createWindow(
    { origin: url, session: session.fromPartition("setup") },
    { width: 480, height: 640, minWidth: 360, minHeight: 480 },
  );
  setupWindow.once("closed", () => {
    setupWindow = undefined;
    openedLink = null;
  });
}

/** Opens the new window first, because the app quits on some systems once the last one is closed. */
function showSource(next: Source): void {
  const previous = window;
  const setup = setupWindow;
  source = next;
  isUndecided = false;
  problem = null;
  window = undefined;
  setupWindow = undefined;
  updateMenu();
  openWindow();
  previous?.destroy();
  setup?.destroy();
}

function showProblem(found: Problem): void {
  const previous = window;
  source = undefined;
  isUndecided = false;
  problem = found;
  window = undefined;
  updateMenu();
  openSetup();
  previous?.destroy();
}

function openExternal(url: string): void {
  if (hidden) {
    log.info(`Not opened: ${url}`);
    return;
  }
  shell.openExternal(url).catch((error: unknown) => log.error(error));
}

function writeToLog(message: string, error: unknown): void {
  const reason = inspect(error);
  log.error(`${message}\n\n${reason}\n\nLog: ${logFile}`);
  mkdirSync(dirname(logFile), { recursive: true, mode: 0o700 });
  appendFileSync(logFile, `${new Date().toISOString()} ${message}. ${reason}\n`, { mode: 0o600 });
}

/** Only the log says why. */
async function fail(message: string, error: unknown): Promise<void> {
  if (failing) {
    return;
  }
  failing = true;
  writeToLog(message, error);
  if (!hidden) {
    const { response } = await dialog.showMessageBox({
      type: "error",
      message,
      detail: "Start Clanki again. If this keeps happening, choose “Show log” to see why.",
      buttons: ["Quit", "Show log"],
    });
    if (response === 1) {
      shell.showItemInFolder(logFile);
    }
  }
  app.exit(1);
}

/** Gives the address of the server on this computer. Also starts it when the user has stopped it. */
const startLocalServer = async (): Promise<string> =>
  sourceServer?.origin ?? startInstalledServer(home);

async function openLocalServer(): Promise<void> {
  const own = session.defaultSession;
  const origin = await startLocalServer();
  await secureSession(own, origin);
  await keepAccess({
    session: own,
    origin,
    home,
    isServerRunning: () =>
      startLocalServer().then(
        (current) => current === origin,
        () => false,
      ),
    onRenewed: () => load(window, origin),
    onFailed: (reason) => void fail("Clanki could not open your data", reason),
  });
  showSource({ origin, session: own });
}

const connection = createConnection({
  vault: createVault(join(app.getPath("userData"), "server-connection")),
  openSocket: createRelaySocket(!app.isPackaged),
  onRefused: (found) => {
    // Several requests can find out.
    if (source?.origin === DESKTOP_APP_ORIGIN) {
      showProblem(found);
    }
  },
});

async function openConnection(): Promise<void> {
  const found = await connection.check();
  if (found) {
    showProblem(found);
  } else {
    showSource({ origin: DESKTOP_APP_ORIGIN, session: session.fromPartition("persist:connected") });
  }
}

async function connect(link: PairingLink): Promise<void> {
  if (!(await hasKeychain())) {
    throw new Error(
      "Clanki cannot keep your sign-in safe on this computer. On Linux, set up a keyring first, such as GNOME Keyring.",
    );
  }
  const leavePrevious = await connection.open(link);
  // Its page belongs to the previous server, and must not send anything to the new one.
  source = undefined;
  window?.destroy();
  await leavePrevious();
  await openConnection();
}

async function returnToLocalServer(): Promise<void> {
  try {
    if (!sourceServer && !hasInstalledServer(home)) {
      await installServer(home, installScript);
    }
    await openLocalServer();
  } catch (error) {
    writeToLog("Clanki could not use this computer", error);
    throw error;
  }
  connection.forget();
  updateMenu();
}

/** One at a time, because each of them changes what the window shows. */
async function switchServer(change: () => Promise<void>): Promise<void> {
  if (isSwitching) {
    throw new Error("Clanki is still busy with the previous choice.");
  }
  isSwitching = true;
  try {
    await change();
  } finally {
    isSwitching = false;
  }
}

function updateMenu(): void {
  const template = getMenuTemplate({
    isPackaged: app.isPackaged,
    canConnect: !sourceServer?.isDevelopment,
    isElsewhere: connection.exists(),
    onChoose: openSetup,
    updateVersion: updates?.getVersion() ?? null,
    onUpdate: () => updates?.install(),
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function answerAppUpdate(request: Request): Response | null {
  switch (`${request.method} ${new URL(request.url).pathname}`) {
    case `GET ${desktopAppUpdateApi.path}`:
      break;
    case `POST ${desktopAppUpdateApi.path}`:
      // After the answer, because this closes the page.
      setImmediate(() => updates?.install());
      return new Response(null, { status: 204 });
    case `POST ${lookForAppUpdateApi.path}`:
      updates?.look();
      break;
    default:
      return null;
  }
  const data: DesktopUpdate | null = app.isPackaged
    ? {
        current: app.getVersion(),
        version: updates?.getVersion() ?? null,
        notes: updates?.getNotes() ?? null,
        releasedAt: updates?.getReleasedAt() ?? null,
        isLooking: updates?.isLooking() ?? false,
      }
    : null;
  return Response.json({ data });
}

function answerLocalPage(request: Request): Response | null {
  switch (`${request.method} ${new URL(request.url).pathname}`) {
    case `POST ${desktopServerChoiceApi.path}`:
      if (sourceServer?.isDevelopment) {
        const message = "This does not work with a development server.";
        return Response.json({ error: { code: "not_available", message } }, { status: 400 });
      }
      openSetup();
      return new Response(null, { status: 204 });
    default:
      return answerAppUpdate(request);
  }
}

async function prepareAppPages(): Promise<void> {
  const connected = session.fromPartition("persist:connected");
  const setup = session.fromPartition("setup");
  await secureSession(connected, DESKTOP_APP_ORIGIN);
  await secureSession(setup, DESKTOP_APP_ORIGIN);
  const answerSetup = createSetup({
    allowLocal: !app.isPackaged,
    getState: () => ({
      link: openedLink,
      problem,
      uses: connection.exists() ? "elsewhere" : isUndecided ? "nothing" : "this-computer",
    }),
    connect: (link) => switchServer(() => connect(link)),
    retry: () => switchServer(openConnection),
    runOnThisComputer: () => switchServer(returnToLocalServer),
  });
  serveApp(connected.protocol, webBuild, async (request) => {
    const appUpdate = answerAppUpdate(request);
    if (appUpdate) {
      return appUpdate;
    }
    const { pathname } = new URL(request.url);
    // Only the setup window may connect to another server.
    if (request.method === "DELETE" && pathname === desktopConnectionApi.path) {
      return answerSetup(request);
    }
    return source ? connection.answer(request) : Response.error();
  });
  serveApp(setup.protocol, webBuild, answerSetup);
}

async function openChosenServer(): Promise<void> {
  try {
    await switchServer(connection.exists() ? openConnection : openLocalServer);
  } catch (error) {
    await fail("Clanki could not start", error);
  }
}

async function start(): Promise<void> {
  // Agents and CI run it hidden, and get no other version than the one they test.
  if (app.isPackaged && (!hidden || updateFeed !== null)) {
    updates = watchForUpdates({
      updater: electronUpdater.autoUpdater,
      feed: updateFeed,
      onWake: (check) => {
        powerMonitor.on("resume", check);
      },
      onDownloaded: updateMenu,
    });
  }
  if (!app.isPackaged) {
    // From source, the bundle has the icon of Electron.
    app.dock?.setIcon(join(import.meta.dirname, "../assets/icon.png"));
  }
  updateMenu();
  secureNavigation(
    app,
    (contents) =>
      contents.session === session.defaultSession ? (source?.origin ?? "") : DESKTOP_APP_ORIGIN,
    openExternal,
  );
  serveLocalPage(session.defaultSession.protocol, () => source?.origin ?? "", answerLocalPage);
  if (sourceServer?.isDevelopment) {
    await openChosenServer();
    return;
  }
  await prepareAppPages();
  isUndecided =
    !connection.exists() && (sourceServer ? sourceServer.isFirstStart : !hasInstalledServer(home));
  if (!isUndecided) {
    await openChosenServer();
  }
  hasStarted = true;
  if (openedLink || isUndecided) {
    openSetup();
  }
}

/** Only shows the link: the page asks before anything uses it. */
function receiveLink(link: string): void {
  openedLink = link;
  if (hasStarted) {
    openSetup();
  }
}

app.setAboutPanelOptions({
  applicationName: "Clanki",
  // From source, Electron takes its own version for the app's.
  applicationVersion: app.isPackaged ? app.getVersion() : "from source",
  version: `Electron ${process.versions.electron}`,
});
app.enableSandbox();
registerAppScheme(protocol);
if (app.isPackaged && !hidden) {
  // From source, the system would open Electron itself, without this app. A hidden app is a test.
  app.setAsDefaultProtocolClient("clanki");
}
blockNameLookups(app);

// The lock belongs to the profile, so copies with their own home run next to each other.
if (app.requestSingleInstanceLock()) {
  app.on("second-instance", (_event, argv) => {
    const link = findLink(argv);
    if (link) {
      receiveLink(link);
    } else {
      openWindow();
    }
  });
  // How macOS passes a link on.
  app.on("open-url", (event, url) => {
    event.preventDefault();
    if (isConnectLink(url)) {
      receiveLink(url);
    }
  });
  app.on("activate", openWindow);
  app.on("window-all-closed", () => {
    // An app for macOS stays open without a window.
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
  // Not awaited: Electron gets ready only after this file has run.
  void app.whenReady().then(start);
} else {
  app.quit();
}
