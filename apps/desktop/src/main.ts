import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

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
  desktopLoginStartApi,
  desktopServerChoiceApi,
  lookForAppUpdateApi,
} from "@clanki/contracts/api/desktop";
import type { DesktopUpdate } from "@clanki/contracts/api/desktop-update";

import { registerAppScheme, serveApp, serveLocalPage } from "./app-protocol.ts";
import { createConnection, type Problem } from "./connection.ts";
import { parseEnvironment } from "./environment.ts";
import { stayHidden } from "./hidden.ts";
import { hasInstalledServer, startInstalledServer } from "./installed-server.ts";
import { createLoginStart } from "./login-start.ts";
import { getMenuTemplate } from "./menu.ts";
import { findLink, isConnectLink } from "./pairing-link.ts";
import { loadOrPickPort } from "./port.ts";
import { createRelaySocket } from "./relay-socket.ts";
import {
  blockNameLookups,
  cutOff,
  secureNavigation,
  secureSession,
  webPreferences,
} from "./security.ts";
import { keepAccess } from "./access.ts";
import { getOrigin, serverEnvironment } from "./server-environment.ts";
import { locateServer } from "./server-location.ts";
import { createSetup } from "./setup.ts";
import { InvalidSettings, openDesktopSettings } from "./settings.ts";
import { log } from "@clanki/contracts/log";
import { parseJsonRecord, parseUnknown } from "@clanki/contracts/parse";
import { startServer, type Server } from "@clanki/server-process";
import { answerUpdateRequest } from "@clanki/server-process/updates";
import { answerTailscaleRequest, createTailscaleSwitch } from "./tailscale.ts";
import { createTray, type ServerTray } from "./tray.ts";
import { type Updates, watchForUpdates } from "./updates.ts";
import { createVault, hasKeychain } from "./vault.ts";

// Before anything can fail, also reading the environment.
if (process.env.CLANKI_DESKTOP_HIDDEN === "1") {
  stayHidden(app);
}
const { home, profile, hidden, devServerUrl, updateFeed } = parseEnvironment(
  process.env,
  app.isPackaged,
);
const SERVER_START_TIMEOUT_MS = 60_000;
const logFile = join(home, "logs", "desktop-server.log");
const { host, entry, webBuild } = locateServer(app.isPackaged ? process.resourcesPath : null);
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
let server: Server | undefined;
let tailscale: ReturnType<typeof createTailscaleSwitch> | undefined;
/** Only an installed app has them. */
let updates: Updates | null = null;
/** While this app runs the server, which then goes on after the user quits. Only of an installed app. */
let tray: ServerTray | undefined;
/** The user stops Clanki, it restarts for an update, or the Mac shuts down. */
let isLeaving = false;
let quitting = false;
/** Not after a start at login, until the user opens the app. */
let opensWindow = true;
let failing = false;

/** From source it would start Electron, and a hidden app is a test, which must not change this Mac. */
const loginStart =
  app.isPackaged && !hidden
    ? createLoginStart({
        app,
        file: join(profile, "login-start"),
        openSystemSettings: () =>
          openExternal("x-apple.systempreferences:com.apple.LoginItems-Settings.extension"),
      })
    : null;

/** That of the top bar of the page. */
const TITLE_BAR_HEIGHT = 48;
/** The window buttons are 14 high. */
const WINDOW_BUTTONS_INSET = (TITLE_BAR_HEIGHT - 14) / 2;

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
    void app.dock?.show();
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
  opensWindow = true;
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
  if (opensWindow) {
    openWindow();
  }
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

/** Only the log says why, unless the user can solve it. */
async function fail(message: string, error: unknown): Promise<void> {
  if (failing || quitting) {
    return;
  }
  failing = true;
  const reason = error instanceof Error ? error.message : String(error);
  log.error(`${message}\n\n${reason}\n\nLog: ${logFile}`);
  mkdirSync(dirname(logFile), { recursive: true, mode: 0o700 });
  appendFileSync(logFile, `${message}. ${reason}\n`, { mode: 0o600 });

  if (!hidden) {
    const { response } = await dialog.showMessageBox({
      type: "error",
      message,
      detail:
        error instanceof InvalidSettings
          ? reason
          : "Start Clanki again. If this keeps happening, choose “Show log” to see why.",
      buttons: ["Quit", "Show log"],
    });
    if (response === 1) {
      shell.showItemInFolder(logFile);
    }
  }
  await quitServer();
  app.exit(1);
}

function leave(): void {
  isLeaving = true;
  app.quit();
}

/** Leaves only the icon in the menu bar. */
function closeWindows(): void {
  window?.destroy();
  setupWindow?.destroy();
  app.dock?.hide();
}

async function quitServer(): Promise<void> {
  quitting = true;
  await stopOwnServer();
}

/** The server last: once it is gone, its port is anyone's. */
async function stopOwnServer(): Promise<void> {
  const stopping = server;
  server = undefined;
  tray?.destroy();
  tray = undefined;
  cutOff(session.defaultSession);
  await tailscale?.release();
  tailscale = undefined;
  await stopping?.stop();
}

async function startOwnServer(): Promise<string> {
  const port = await loadOrPickPort(join(app.getPath("userData"), "server-port"));
  const { flip, release } = createTailscaleSwitch({
    settings: openDesktopSettings(join(home, "desktop-settings.json")),
    file: join(app.getPath("userData"), "tailscale.json"),
    port,
    env: process.env,
    // Agents and CI run it hidden, and must not change the network of the owner.
    ...(hidden ? { programs: [] } : {}),
  });
  tailscale = { flip, release };
  const started = await startServer({
    host,
    entry,
    home,
    env: { ...serverEnvironment(port), DESKTOP_APP: "1", ELECTRON_RUN_AS_NODE: "1" },
    logFile,
    startTimeoutMs: SERVER_START_TIMEOUT_MS,
    answer: async (message) =>
      (await answerTailscaleRequest(message, flip)) ??
      answerUpdateRequest(message, app.isPackaged ? app.getVersion() : null, updates),
  });
  server = started;
  if (app.isPackaged && !hidden) {
    tray = createTray({
      version: app.getVersion(),
      onOpen: openWindow,
      onUpdate: () => updates?.install(),
      onStop: leave,
    });
    tray.showMenu(updates?.getVersion() ?? null);
  }
  void started.exited.then(() => {
    cutOff(session.defaultSession);
    if (server === started) {
      void release();
      void fail("Clanki stopped unexpectedly", new Error("Its server ended by itself."));
    }
  });
  return getOrigin(port);
}

/** Shows the server on this computer: the installed one, which goes on without this app, or its own. */
async function openLocalServer(): Promise<void> {
  const own = session.defaultSession;
  const isInstalled = devServerUrl === null && hasInstalledServer(home);
  let origin: string;
  try {
    if (devServerUrl) {
      ({ origin } = new URL(devServerUrl));
    } else {
      origin = await (isInstalled ? startInstalledServer(home) : startOwnServer());
    }
    await secureSession(own, origin);
    await keepAccess({
      session: own,
      origin,
      home,
      isServerRunning: () => {
        if (isInstalled) {
          return startInstalledServer(home).then(
            (current) => current === origin,
            () => false,
          );
        }
        return !quitting && (server?.isRunning() ?? devServerUrl !== null);
      },
      onRenewed: () => load(window, origin),
      onFailed: (reason) => void fail("Clanki could not open your data", reason),
    });
  } catch (error) {
    await fail("Clanki could not start", error);
    return;
  }
  if (isInstalled) {
    // That server starts by itself.
    loginStart?.suspend();
  } else if (loginStart && app.isInApplicationsFolder()) {
    // Not from the disk image, which is gone after a restart.
    loginStart.setUp();
  }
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
  await stopOwnServer();
  loginStart?.suspend();
  await openConnection();
}

async function returnToLocalServer(): Promise<void> {
  connection.forget();
  await openLocalServer();
}

/** One at a time, because each of them can stop or start the server of this computer. */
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
    canConnect: devServerUrl === null,
    isElsewhere: connection.exists(),
    onConnect: openSetup,
    onReturn: () => {
      switchServer(returnToLocalServer).catch((error: unknown) => log.warn(error));
    },
    updateVersion: updates?.getVersion() ?? null,
    onUpdate: () => updates?.install(),
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  tray?.showMenu(updates?.getVersion() ?? null);
}

/** Its own server tells the page about the update of both. */
const isApart = () => source?.origin === DESKTOP_APP_ORIGIN || (!server && !devServerUrl);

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
  const data: DesktopUpdate | null = isApart()
    ? {
        current: app.isPackaged ? app.getVersion() : null,
        version: updates?.getVersion() ?? null,
        notes: updates?.getNotes() ?? null,
        releasedAt: updates?.getReleasedAt() ?? null,
        isLooking: updates?.isLooking() ?? false,
      }
    : null;
  return Response.json({ data });
}

async function answerLoginStart(request: Request): Promise<Response> {
  if (!loginStart || !server) {
    return Response.json({ data: null });
  }
  if (request.method === "PUT") {
    const { body } = desktopLoginStartApi.endpoints.PUT;
    try {
      const { isOn } = parseUnknown(body, parseJsonRecord(await request.text()), "Send a choice");
      loginStart.change(isOn);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return Response.json({ error: { code: "not_changed", message } }, { status: 400 });
    }
  }
  return Response.json({ data: { isOn: loginStart.isOn() } });
}

async function answerLocalPage(request: Request): Promise<Response | null> {
  switch (`${request.method} ${new URL(request.url).pathname}`) {
    case `POST ${desktopServerChoiceApi.path}`:
      if (devServerUrl) {
        const message = "This does not work with a development server.";
        return Response.json({ error: { code: "not_available", message } }, { status: 400 });
      }
      openSetup();
      return new Response(null, { status: 204 });
    case `GET ${desktopLoginStartApi.path}`:
    case `PUT ${desktopLoginStartApi.path}`:
      return answerLoginStart(request);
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
      onInstall: () => {
        isLeaving = true;
      },
    });
  }
  if (!app.isPackaged) {
    // From source, the bundle has the icon of Electron.
    app.dock?.setIcon(join(import.meta.dirname, "../assets/icon.png"));
  }
  // Comes before the system asks to quit, which must not hold a shutdown or logout back.
  powerMonitor.on("shutdown", () => {
    isLeaving = true;
  });
  process.on("SIGTERM", leave);
  updateMenu();
  secureNavigation(
    app,
    (contents) =>
      contents.session === session.defaultSession ? (source?.origin ?? "") : DESKTOP_APP_ORIGIN,
    openExternal,
  );
  serveLocalPage(session.defaultSession.protocol, () => source?.origin ?? "", answerLocalPage);
  if (devServerUrl) {
    await switchServer(openLocalServer);
    return;
  }
  await prepareAppPages();
  // A server that was removed has left its data, and the app goes on with that.
  isUndecided =
    !connection.exists() && !hasInstalledServer(home) && !existsSync(join(home, "data"));
  if (!isUndecided) {
    opensWindow = !app.getLoginItemSettings().wasOpenedAtLogin;
    if (!opensWindow) {
      app.dock?.hide();
    }
    await switchServer(connection.exists() ? openConnection : openLocalServer);
    opensWindow = true;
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
    // On macOS, the automations keep running without a window.
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
  app.on("before-quit", (event) => {
    if (tray && !isLeaving) {
      event.preventDefault();
      closeWindows();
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
