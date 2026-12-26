// Desktop app: runs the Next.js app and its WhatsApp backend inside Electron.
// The backend listens only on 127.0.0.1, on a random port, and only this app's
// window carries the key that lets it in.

const { app, BrowserWindow, Menu, dialog, powerSaveBlocker, session, shell } = require("electron");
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
};

let mainWindow = null;
let serverUrl = null;
let keepAwakeId = null;
let quitting = false;
let updateCheckRunning = false;
let updateDownloaded = false;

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
  const settings = { ...DEFAULT_SETTINGS, ...saved };
  for (const [key, value] of Object.entries(settings)) {
    if (key in DEFAULT_SETTINGS || key === "MAX_RECIPIENTS") process.env[key] = String(value);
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

  // Closing the window keeps the app running, so campaigns continue; quit with Cmd+Q.
  // On Windows closing quits, so it asks first while messages are still going out.
  mainWindow.on("close", (event) => {
    if (quitting) return;
    if (process.platform === "darwin") {
      event.preventDefault();
      mainWindow.hide();
      return;
    }
    if (isBusy()) {
      const choice = dialog.showMessageBoxSync(mainWindow, {
        type: "warning",
        buttons: ["Keep running", "Quit anyway"],
        defaultId: 0,
        cancelId: 0,
        title: "Campaign in progress",
        message: "Messages are still being sent or scheduled.",
        detail: "Quitting stops them. Unsent messages will not go out.",
      });
      if (choice === 0) event.preventDefault();
    }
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

/** Keeps the computer awake while a campaign is sending or scheduled. */
function updateKeepAwake() {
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
        autoUpdater.quitAndInstall();
      }
    });
  }

  setTimeout(() => void checkForUpdates(false), 30_000);
  setInterval(() => void checkForUpdates(false), UPDATE_CHECK_INTERVAL_MS);
}

async function latestRelease() {
  const response = await fetch(
    `https://api.github.com/repos/${REPOSITORY.owner}/${REPOSITORY.repo}/releases/latest`,
    { headers: { Accept: "application/vnd.github+json", "User-Agent": "WhatsApp-Campaign-updater" } },
  );
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const release = await response.json();
  return { version: String(release.tag_name || "").replace(/^v/, ""), url: release.html_url || RELEASES_URL };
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
        detail: `${error?.message || error}\n\nYou can download the latest version from the Releases page.`,
      });
    }
  } finally {
    updateCheckRunning = false;
  }
}

app.on("before-quit", () => {
  quitting = true;
});

// Quit properly when the system asks (for example at shutdown or logout), so the
// WhatsApp Chrome closes with the app.
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    quitting = true;
    app.quit();
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
