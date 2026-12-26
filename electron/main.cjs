// Desktop app: runs the Next.js app and its WhatsApp backend inside Electron.
// The backend listens only on 127.0.0.1, on a random port, and only this app's
// window carries the key that lets it in.

const { app, BrowserWindow, Menu, dialog, powerMonitor, powerSaveBlocker, session, shell } = require("electron");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const APP_DIR = app.getAppPath();
const DATA_DIR = path.join(app.getPath("userData"), "whatsapp");
const SETTINGS_FILE = path.join(app.getPath("userData"), "settings.json");
const REPOSITORY = { owner: "adil-java", repo: "Whatsapp-bulk-msg-sender" };
const RELEASES_URL = `https://github.com/${REPOSITORY.owner}/${REPOSITORY.repo}/releases/latest`;
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
// On macOS a closed window keeps the app running. With nothing to send, Chrome is
// closed after this long to free its memory, and reopened when the window shows.
const IDLE_SLEEP_MS = 5 * 60 * 1000;
const QUIT_CHOICES = ["ask", "stay", "logout"];

// Sending limits; edit settings.json in the app's data folder to change them.
const DEFAULT_SETTINGS = {
  MESSAGE_DELAY_MS: 15000,
  BATCH_SIZE: 10,
  BATCH_PAUSE_SECONDS: 120,
  DAILY_MESSAGE_LIMIT: 100,
  // "pinned" runs the WhatsApp Web version this release was tested with, "latest"
  // runs whatever WhatsApp serves today, and a version number (for example
  // 2.3000.1060814934-alpha) loads that version from the wa-version archive.
  WHATSAPP_WEB_VERSION: "pinned",
  // What quitting does to the WhatsApp login: "ask", "stay" linked, or "logout".
  WHATSAPP_ON_QUIT: "ask",
};

let mainWindow = null;
let serverUrl = null;
let keepAwakeId = null;
let quitting = false;
let updateCheckRunning = false;
let updateDownloaded = false;
let settings = { ...DEFAULT_SETTINGS };
let quitDialogOpen = false;
let hiddenSince = null;

// A packaged app must not be opened with a debugger attached: that would let any
// local program drive the WhatsApp session.
const DEBUG_SWITCHES = ["remote-debugging-port", "remote-debugging-pipe", "inspect", "inspect-brk", "js-flags"];
if (app.isPackaged && DEBUG_SWITCHES.some((name) => app.commandLine.hasSwitch(name))) {
  console.error("WhatsApp Campaign cannot be started with debugging options.");
  app.exit(1);
}

// Two copies of the app would open two Chromes on one WhatsApp session, and
// WhatsApp would keep disconnecting both.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow);
  hardenWebContents();
  app.whenReady().then(start).catch((error) => {
    dialog.showErrorBox("WhatsApp Campaign could not start", String(error?.stack || error));
    app.quit();
  });
}

function loadSettings() {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"));
  } catch {
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, `${JSON.stringify(DEFAULT_SETTINGS, null, 2)}\n`);
  }
  // Version 1.0.0 saved a 20-recipient cap by default; campaigns are now unlimited.
  if (saved.MAX_RECIPIENTS === 20) {
    delete saved.MAX_RECIPIENTS;
    fs.writeFileSync(SETTINGS_FILE, `${JSON.stringify(saved, null, 2)}\n`);
  }
  settings = { ...DEFAULT_SETTINGS, ...saved };
  if (!QUIT_CHOICES.includes(settings.WHATSAPP_ON_QUIT)) settings.WHATSAPP_ON_QUIT = "ask";
  for (const [key, value] of Object.entries(settings)) {
    if (key in DEFAULT_SETTINGS || key === "MAX_RECIPIENTS") process.env[key] = String(value);
  }
}

/** Changes one value in settings.json, keeping the others as the user wrote them. */
function saveSetting(key, value) {
  settings[key] = value;
  try {
    let saved = {};
    try {
      saved = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"));
    } catch {
      saved = { ...DEFAULT_SETTINGS };
    }
    saved[key] = value;
    fs.writeFileSync(SETTINGS_FILE, `${JSON.stringify(saved, null, 2)}\n`);
  } catch {
    // The choice still applies until the app quits.
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function startServer(token) {
  process.env.NODE_ENV = "production";
  process.env.WHATSAPP_DATA_DIR = DATA_DIR;
  process.env.DESKTOP_TOKEN = token;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  loadSettings();

  if (!fs.existsSync(path.join(APP_DIR, ".next", "BUILD_ID"))) {
    throw new Error("The app has not been built yet. Run: npm run desktop:build");
  }

  const port = await freePort();
  const next = require("next");
  const nextApp = next({ dev: false, dir: APP_DIR, hostname: "127.0.0.1", port });
  await nextApp.prepare();
  const handle = nextApp.getRequestHandler();

  await new Promise((resolve, reject) => {
    const expectedHost = `127.0.0.1:${port}`;
    const server = http.createServer((request, response) => {
      // Rejects pages that reach this port through another host name (DNS rebinding).
      if (request.headers.host !== expectedHost) {
        response.writeHead(421, { "Content-Type": "text/plain" });
        response.end("Misdirected request");
        return;
      }
      handle(request, response);
    });
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return `http://127.0.0.1:${port}`;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 900,
    minHeight: 640,
    title: "WhatsApp Campaign",
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
    },
  });

  // Closing the window keeps the app running on macOS, so campaigns continue; quit
  // with Cmd+Q. On Windows closing quits, after the same questions as quitting.
  mainWindow.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    if (process.platform === "darwin") mainWindow.hide();
    else void requestQuit();
  });
  mainWindow.on("hide", () => {
    hiddenSince = Date.now();
  });
  mainWindow.on("show", () => {
    hiddenSince = null;
    globalThis.whatsappProvider?.wake?.();
  });
  // Windows is shutting down or signing out: quit without asking.
  mainWindow.on("session-end", () => {
    quitting = true;
  });
  mainWindow.once("ready-to-show", () => mainWindow.show());
  void mainWindow.loadURL(serverUrl);
}

function isSameApp(url) {
  try {
    return serverUrl !== null && new URL(url).origin === new URL(serverUrl).origin;
  } catch {
    return false;
  }
}

/** Opens only https links, in the normal browser. */
function openExternal(url) {
  try {
    if (new URL(url).protocol === "https:") void shell.openExternal(url);
  } catch {
    // Not a valid URL: ignore it.
  }
}

/** Locks down every window and frame the app creates. */
function hardenWebContents() {
  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-attach-webview", (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      openExternal(url);
      return { action: "deny" };
    });
    for (const name of ["will-navigate", "will-redirect"]) {
      contents.on(name, (event, url) => {
        if (isSameApp(url)) return;
        event.preventDefault();
        openExternal(url);
      });
    }
  });

  app.whenReady().then(() => {
    // The app needs no camera, microphone, location, notifications or similar.
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
  });
}

function showWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function isBusy() {
  const campaigns = [...(globalThis.campaignStore?.values?.() ?? [])];
  const schedules = globalThis.scheduler?.list?.() ?? [];
  return (
    campaigns.some((campaign) => campaign.status === "PROCESSING" || campaign.status === "QUEUED") ||
    schedules.some((entry) => entry.status !== "COMPLETED")
  );
}

function isLinked() {
  const provider = globalThis.whatsappProvider;
  return Boolean(provider?.isLinked?.()) || fs.existsSync(path.join(DATA_DIR, "linked"));
}

/**
 * Closes Chrome; with logout, also unlinks WhatsApp on the phone and deletes the
 * saved login. Returns false when the phone could not be told.
 */
async function stopWhatsApp(logout) {
  const provider = globalThis.whatsappProvider;
  if (provider) {
    if (!logout) {
      await provider.shutdown();
      return true;
    }
    const { unlinkedOnPhone } = await provider.logOut();
    await provider.shutdown();
    return unlinkedOnPhone;
  }
  // WhatsApp was not started in this session; only the saved login is left.
  if (logout) {
    fs.rmSync(path.join(DATA_DIR, "linked"), { force: true });
    fs.rmSync(path.join(DATA_DIR, "session-demo"), { recursive: true, force: true });
    return false;
  }
  return true;
}

/**
 * Asks what to do before quitting: whether to stop messages still going out, and
 * whether to stay linked to WhatsApp. Then closes Chrome properly and quits.
 */
async function requestQuit() {
  if (quitting || quitDialogOpen) return;
  quitDialogOpen = true;

  try {
    const busy = isBusy();
    const linked = isLinked();
    const ask = linked && settings.WHATSAPP_ON_QUIT === "ask";
    let logout = linked && settings.WHATSAPP_ON_QUIT === "logout";
    const parent = mainWindow?.isVisible() ? mainWindow : undefined;
    const busyDetail = "Quitting stops them. Unsent messages will not go out.";
    const linkDetail =
      "Stay linked: the app opens connected next time, with no QR scan.\n" +
      "Log out: removes this computer from Linked devices on your phone and deletes the login from this computer.";

    if (ask) {
      const buttons = busy
        ? ["Keep running", "Quit and stay linked", "Quit and log out"]
        : ["Stay linked", "Log out", "Cancel"];
      const { response, checkboxChecked } = await dialog.showMessageBox(parent, {
        type: busy ? "warning" : "question",
        buttons,
        defaultId: 0,
        cancelId: busy ? 0 : 2,
        title: "Quit WhatsApp Campaign",
        message: busy ? "Messages are still being sent or scheduled." : "Stay linked to WhatsApp?",
        detail: busy ? `${busyDetail}\n\n${linkDetail}` : linkDetail,
        checkboxLabel: "Don't ask again",
      });
      const choice = busy ? ["cancel", "stay", "logout"][response] : ["stay", "logout", "cancel"][response];
      if (choice === "cancel") return;
      logout = choice === "logout";
      if (checkboxChecked) saveSetting("WHATSAPP_ON_QUIT", choice);
    } else if (busy) {
      const { response } = await dialog.showMessageBox(parent, {
        type: "warning",
        buttons: ["Keep running", "Quit anyway"],
        defaultId: 0,
        cancelId: 0,
        title: "Campaign in progress",
        message: "Messages are still being sent or scheduled.",
        detail: busyDetail,
      });
      if (response === 0) return;
    }

    quitting = true;
    // Logging out can take a little while: WhatsApp may need to reconnect first so
    // it can be told. The window stays up meanwhile, showing the connection status.
    if (!logout) mainWindow?.hide();
    let unlinked = true;
    try {
      unlinked = await stopWhatsApp(logout);
    } catch {
      unlinked = !logout;
    }
    if (!unlinked) {
      await dialog.showMessageBox(mainWindow?.isVisible() ? mainWindow : undefined, {
        type: "warning",
        buttons: ["OK"],
        title: "Remove this computer on your phone",
        message: "Logged out on this computer, but WhatsApp could not be reached to unlink it.",
        detail: "On your phone, open WhatsApp → Settings → Linked devices, tap this computer and choose Log out.",
      });
    }
    app.quit();
  } finally {
    quitDialogOpen = false;
  }
}

/** Closes Chrome when the app has sat hidden for a while with nothing to send. */
function sleepWhenIdle() {
  if (hiddenSince === null || Date.now() - hiddenSince < IDLE_SLEEP_MS || isBusy()) return;
  hiddenSince = null;
  void globalThis.whatsappProvider?.sleep?.();
}

/** Keeps the computer awake while a campaign is sending or scheduled. */
function updateKeepAwake() {
  sleepWhenIdle();
  const busy = isBusy();

  if (busy && keepAwakeId === null) {
    keepAwakeId = powerSaveBlocker.start("prevent-app-suspension");
  } else if (!busy && keepAwakeId !== null) {
    powerSaveBlocker.stop(keepAwakeId);
    keepAwakeId = null;
  }
}

async function start() {
  const token = crypto.randomBytes(32).toString("hex");
  serverUrl = await startServer(token);

  await session.defaultSession.cookies.set({
    url: serverUrl,
    name: "wa_desktop",
    value: token,
    httpOnly: true,
    sameSite: "strict",
  });

  createWindow();
  setInterval(updateKeepAwake, 15_000);
  buildMenu();
  setupUpdates();

  app.on("activate", showWindow);
}

function buildMenu() {
  const checkItem = { label: "Check for Updates…", click: () => void checkForUpdates(true) };
  const template = [
    ...(process.platform === "darwin"
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              checkItem,
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : [{ label: "File", submenu: [{ role: "quit" }] }]),
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        ...(process.platform === "darwin" ? [] : [checkItem]),
        { label: "Release Notes", click: () => openExternal(RELEASES_URL) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** Compares dotted version numbers such as 1.0.4 and 1.0.10. */
function isNewer(candidate, current) {
  const parse = (version) => String(version).replace(/^v/, "").split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const a = parse(candidate);
  const b = parse(current);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if ((a[index] ?? 0) !== (b[index] ?? 0)) return (a[index] ?? 0) > (b[index] ?? 0);
  }
  return false;
}

/**
 * Windows installs updates from GitHub Releases in the app. macOS only installs
 * updates into signed apps, so there the app opens the download page instead.
 */
function setupUpdates() {
  if (!app.isPackaged) return;

  if (process.platform === "win32") {
    const { autoUpdater } = require("electron-updater");
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on("update-downloaded", (info) => {
      updateDownloaded = true;
      const busy = isBusy();
      const choice = dialog.showMessageBoxSync(mainWindow, {
        type: "info",
        buttons: ["Restart now", "Later"],
        defaultId: busy ? 1 : 0,
        cancelId: 1,
        title: "Update ready",
        message: `WhatsApp Campaign ${info.version} is ready to install.`,
        detail: busy
          ? "Messages are still being sent or scheduled; restarting now stops them. Choose Later to install when you quit."
          : "The app restarts to finish. Your WhatsApp login stays linked.",
      });
      if (choice === 0) {
        quitting = true;
        void stopWhatsApp(false)
          .catch(() => undefined)
          .finally(() => autoUpdater.quitAndInstall());
      }
    });
  }

  setTimeout(() => void checkForUpdates(false), 30_000);
  setInterval(() => void checkForUpdates(false), UPDATE_CHECK_INTERVAL_MS);
}

/**
 * Reads the newest version from where the Releases page's "latest" link leads.
 * Unlike GitHub's API, the page has no hourly limit, which many users sharing one
 * office or mobile connection would otherwise run into.
 */
async function latestRelease() {
  const response = await fetch(RELEASES_URL, {
    method: "HEAD",
    redirect: "follow",
    headers: { "User-Agent": "WhatsApp-Campaign-updater" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}. Try again later.`);
  const match = new URL(response.url).pathname.match(/\/releases\/tag\/v?([^/]+)$/);
  if (!match) throw new Error("GitHub did not say which version is the latest.");
  return { version: decodeURIComponent(match[1]), url: response.url };
}

/** Looks for a newer release; when asked from the menu, also says when there is none. */
async function checkForUpdates(manual) {
  if (!app.isPackaged) {
    if (manual) dialog.showMessageBox(mainWindow, { message: "Updates are only checked in the installed app." });
    return;
  }
  if (updateCheckRunning) return;
  if (updateDownloaded) {
    if (manual) dialog.showMessageBox(mainWindow, { message: "An update is downloaded and installs when you quit." });
    return;
  }
  updateCheckRunning = true;

  try {
    const release = await latestRelease();
    if (!isNewer(release.version, app.getVersion())) {
      if (manual) {
        dialog.showMessageBox(mainWindow, {
          type: "info",
          message: "You have the latest version.",
          detail: `WhatsApp Campaign ${app.getVersion()}`,
        });
      }
      return;
    }

    const windows = process.platform === "win32";
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "info",
      buttons: [windows ? "Download and install" : "Open download page", "Not now"],
      defaultId: 0,
      cancelId: 1,
      title: "Update available",
      message: `WhatsApp Campaign ${release.version} is available.`,
      detail: `You have ${app.getVersion()}. Updates keep the app working when WhatsApp changes WhatsApp Web.`,
    });
    if (response !== 0) return;

    if (windows) {
      const { autoUpdater } = require("electron-updater");
      await autoUpdater.checkForUpdates();
      await autoUpdater.downloadUpdate();
    } else {
      openExternal(release.url);
    }
  } catch (error) {
    if (manual) {
      dialog.showMessageBox(mainWindow, {
        type: "warning",
        message: "Could not check for updates.",
        detail: `${error?.message || error}\n\nCheck your internet connection, or download the latest version from the Releases page (Help → Release Notes).`,
      });
    }
  } finally {
    updateCheckRunning = false;
  }
}

// Cmd+Q, the Dock and the menu come here first: ask, close Chrome, then quit.
app.on("before-quit", (event) => {
  if (quitting) return;
  event.preventDefault();
  void requestQuit();
});

/** Quits without asking, for shutdown and signals, still closing Chrome properly. */
function quitNow() {
  if (quitting) return;
  quitting = true;
  void stopWhatsApp(false)
    .catch(() => undefined)
    .finally(() => {
      app.quit();
      // An open question (for example the quit question itself) can hold up quit.
      setTimeout(() => app.exit(0), 3_000).unref();
    });
}

app.whenReady().then(() => {
  // macOS is shutting down or logging out: do not hold it up with a question.
  powerMonitor.on("shutdown", quitNow);
});

// Quit properly when the system asks, so the WhatsApp Chrome closes with the app.
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, quitNow);
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
