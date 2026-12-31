import "server-only";

import { execFileSync } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer";
import QRCode from "qrcode";
import { Client, LocalAuth, MessageMedia } from "whatsapp-web.js";
import { browserEnvironment, findBrowserExecutable, linkedDeviceIdentity } from "@/lib/browser-path";
import { getDataDir } from "@/lib/data-dir";
import type { Attachment } from "@/lib/attachment-limits";
import type { MessagingProvider } from "@/lib/providers/messaging-provider";
import { recipientNumberCandidates } from "@/lib/recipient-candidates";
import type { ConnectionSnapshot, WhatsAppStatus } from "@/lib/types";
import { chooseWebVersion, prepareWebVersion, type WebVersionOptions } from "@/lib/whatsapp-web-version";

const SESSION_DATA_PATH = getDataDir();
const SESSION_CLIENT_ID = "demo";
// Present while a WhatsApp account is linked, so the app can reconnect after a restart.
const LINKED_MARKER = path.join(SESSION_DATA_PATH, "linked");
const SESSION_PROFILE_DIR = path.join(SESSION_DATA_PATH, `session-${SESSION_CLIENT_ID}`);
// WhatsApp login codes expire after a few minutes; ask for a new one this often.
const PAIRING_CODE_REFRESH_MS = 180_000;
// The tested WhatsApp Web page is downloaded here once.
const WEB_VERSION_DIR = path.join(SESSION_DATA_PATH, "web-version");
// After the QR is scanned, WhatsApp normally confirms within a few seconds and
// loads the account within a minute. Past this, linking has stalled.
const AUTH_TIMEOUT_MS = 120_000;
// WhatsApp unlinks in the background after logout is asked for; wait this long for it.
const LOGOUT_CONFIRM_MS = 15_000;
// To unlink while not connected, the app first reconnects with the saved login.
const LOGOUT_RECONNECT_MS = 60_000;
const AUTH_STALLED_MESSAGE =
  "WhatsApp did not finish linking. WhatsApp may have changed WhatsApp Web: check for an update of this app, then click Retry connection.";

/** The browser WhatsApp Web runs in, or undefined for none (or puppeteer's default in development). */
function browserExecutable(): string | undefined {
  let puppeteerChrome: string | undefined;
  try {
    puppeteerChrome = puppeteer.executablePath();
  } catch {
    // No Chrome downloaded by puppeteer.
  }
  return findBrowserExecutable(process.env, process.platform, existsSync, puppeteerChrome);
}

/** Lists running processes as [pid, command line]. */
function listProcesses(): Array<[number, string]> {
  try {
    if (process.platform === "win32") {
      const output = execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' OR Name='msedge.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress",
        ],
        { encoding: "utf8", windowsHide: true, timeout: 15_000 },
      ).trim();
      if (!output) return [];
      const parsed: unknown = JSON.parse(output);
      const rows = (Array.isArray(parsed) ? parsed : [parsed]) as Array<{ ProcessId?: number; CommandLine?: string | null }>;
      return rows
        .filter((row) => typeof row.ProcessId === "number")
        .map((row) => [row.ProcessId as number, row.CommandLine ?? ""]);
    }
    const output = execFileSync("ps", ["-ax", "-o", "pid=,command="], { encoding: "utf8" });
    return output.split("\n").flatMap((line): Array<[number, string]> => {
      const match = /^\s*(\d+)\s+(.*)$/.exec(line);
      return match ? [[Number(match[1]), match[2]]] : [];
    });
  } catch {
    return [];
  }
}

/**
 * Stops headless Chromes still using the WhatsApp session folder, for example one
 * left running after the server was stopped. Two Chromes on one session make
 * WhatsApp disconnect them again and again.
 */
function closeLeftoverBrowsers(): void {
  const windows = process.platform === "win32";
  const profile = windows ? SESSION_PROFILE_DIR.toLowerCase() : SESSION_PROFILE_DIR;
  for (const [pid, rawCommand] of listProcesses()) {
    const command = windows ? rawCommand.toLowerCase() : rawCommand;
    // Only the main browser process: it carries the profile flag, and its helpers exit with it.
    if (command.includes("--type=")) continue;
    const usesProfile =
      command.includes(`--user-data-dir=${profile}`) || command.includes(`--user-data-dir="${profile}"`);
    if (!usesProfile) continue;
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Already gone.
    }
  }
}

export class WhatsAppWebProvider implements MessagingProvider {
  private client: Client | null = null;
  private status: WhatsAppStatus = "DISCONNECTED";
  private error?: string;
  private qrDataUrl: string | null = null;
  private initialization: Promise<void> | null = null;
  private accountCountryCode = "";
  /** Set while WhatsApp shows its newer /login/ page, which the library cannot read. */
  private loginPageClient: Client | null = null;
  private resumeAttempted = false;
  /** Set when linking with a phone-number code instead of a QR code. */
  private pairingPhone: string | null = null;
  private pairingCode: string | null = null;
  /** The client whose QR is read from the page, as WhatsApp painted it. */
  private paintedQrClient: Client | null = null;
  private authTimer: ReturnType<typeof setTimeout> | null = null;
  /** Set after a stalled login was retried once, so it is not retried forever. */
  private authRetried = false;
  /** Counts connect attempts, so a slow start can tell it was cancelled. */
  private connectAttempt = 0;
  /** Set while the desktop app has closed Chrome to save memory; showing the window ends it. */
  private sleeping = false;

  constructor() {
    // Close Chrome when the server stops (Ctrl+C), so it is not left running.
    process.once("exit", () => {
      try {
        this.client?.pupBrowser?.process()?.kill("SIGKILL");
      } catch {
        // Already gone.
      }
    });
  }

  /**
   * Reconnects in the background when an account was linked before the server
   * restarted. The saved login is reused, so no QR scan is needed.
   */
  resumeIfLinked(): void {
    if (this.sleeping || this.resumeAttempted || this.status !== "DISCONNECTED" || !existsSync(LINKED_MARKER)) return;
    this.resumeAttempted = true;
    void this.connect();
  }

  async connect(options: { phoneNumber?: string } = {}, retry = false): Promise<void> {
    if (this.status === "CONNECTED" || this.initialization) return;

    if ((process.platform === "win32" || process.env.DESKTOP_TOKEN) && !browserExecutable()) {
      this.status = "ERROR";
      this.error = "Google Chrome or Microsoft Edge is needed to connect WhatsApp. Install one and try again.";
      return;
    }

    this.sleeping = false;
    if (!retry) this.authRetried = false;
    this.clearAuthTimer();
    this.status = "STARTING";
    this.error = undefined;
    this.qrDataUrl = null;
    this.pairingCode = null;
    this.pairingPhone = options.phoneNumber ?? null;
    closeLeftoverBrowsers();
    this.clearRestoredTabs();

    const attempt = ++this.connectAttempt;
    this.initialization = (async () => {
      const web = await prepareWebVersion(
        chooseWebVersion(process.env.WHATSAPP_WEB_VERSION, new Date()),
        WEB_VERSION_DIR,
      );
      // Disconnect was clicked while the page was downloading.
      if (this.connectAttempt !== attempt) return;

      const client = this.createClient(this.pairingPhone, web);
      this.client = client;
      this.watchLoginPage(client);
      await client.initialize().catch(async (error: unknown) => {
        if (this.client === client && this.loginPageClient === client) {
          // The library timed out waiting for internals that the /login/ page does not
          // have. Keep the browser open: the QR is shown from the page itself, and the
          // library takes over again when WhatsApp leaves the login page after linking.
          return;
        }
        await this.fail(client, this.errorMessage(error));
      });
    })();

    // Initialization remains pending until WhatsApp authentication completes.
    // Do not await it here or the connect API would block before the QR is scanned.
  }

  /**
   * Logs out: unlinks this computer on the phone and deletes the saved login.
   * Returns false when WhatsApp could not be told, so the device is still listed
   * under Linked devices on the phone.
   */
  async disconnect(): Promise<boolean> {
    const client = this.client;
    const connected = this.status === "CONNECTED";
    this.client = null;
    this.initialization = null;
    this.connectAttempt += 1;
    this.loginPageClient = null;
    this.paintedQrClient = null;
    this.clearAuthTimer();
    this.setLinked(false);
    this.qrDataUrl = null;
    this.pairingCode = null;
    this.accountCountryCode = "";
    this.error = undefined;
    this.status = "DISCONNECTED";

    let unlinked = false;
    if (client) {
      if (connected) unlinked = await this.unlinkOnPhone(client);
      try {
        await client.destroy();
      } catch {
        // Already closed.
      }
    }
    this.removeSavedLogin();
    // Shown on the page until the next connect.
    if (connected && !unlinked) {
      this.error =
        "Logged out on this computer, but WhatsApp did not confirm it. On your phone, open Linked devices and remove this computer.";
    }
    return unlinked;
  }

  /**
   * Asks WhatsApp to remove this computer from Linked devices, then waits until it
   * has. WhatsApp sends the request from a background worker and returns at once,
   * so closing Chrome straight away can lose it.
   */
  private async unlinkOnPhone(client: Client): Promise<boolean> {
    const page = client.pupPage;
    if (!page) return false;
    try {
      await page.evaluate(() => {
        type Bus = { triggerLogout?: () => void };
        type Socket = { logout?: () => void };
        const whatsAppRequire = (window as unknown as { require(name: string): unknown }).require;
        const bus = (whatsAppRequire("WAWebBackendEventBus") as { BackendEventBus?: Bus } | null)?.BackendEventBus;
        if (bus?.triggerLogout) bus.triggerLogout();
        else (whatsAppRequire("WAWebSocketModel") as { Socket?: Socket } | null)?.Socket?.logout?.();
      });
    } catch {
      return false;
    }

    const deadline = Date.now() + LOGOUT_CONFIRM_MS;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      // Once unlinked, WhatsApp closes the session or reloads to its QR screen.
      if (!client.pupBrowser?.isConnected()) return true;
      try {
        const done = await page.evaluate(() => {
          const whatsAppRequire = (window as unknown as { require?(name: string): unknown }).require;
          const state = (
            whatsAppRequire?.("WAWebBackendEventBus") as { BackendEventBus?: { socketState?: string } } | null
          )?.BackendEventBus?.socketState;
          return state === "UNPAIRED" || state === "UNPAIRED_IDLE" || Boolean(document.querySelector("[data-ref]"));
        });
        if (done) return true;
      } catch {
        // The page reloads after logging out; look again.
      }
    }
    return false;
  }

  private removeSavedLogin(): void {
    this.setLinked(false);
    try {
      // Windows can hold Chrome's files for a moment after it closes.
      rmSync(SESSION_PROFILE_DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch {
      // Without the link marker the leftover files are not used to reconnect.
    }
  }

  private async waitForStatus(done: (status: WhatsAppStatus) => boolean, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!done(this.status) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  /** True while a WhatsApp account is linked on this computer, connected or not. */
  isLinked(): boolean {
    return this.status === "CONNECTED" || existsSync(LINKED_MARKER);
  }

  /**
   * Closes Chrome and frees its memory, keeping the saved login so the next start
   * needs no QR scan. Used when the desktop app quits.
   */
  async shutdown(): Promise<void> {
    const client = this.client;
    this.client = null;
    this.initialization = null;
    this.connectAttempt += 1;
    this.loginPageClient = null;
    this.paintedQrClient = null;
    this.clearAuthTimer();
    this.qrDataUrl = null;
    this.pairingCode = null;
    this.accountCountryCode = "";
    this.error = undefined;
    this.status = "DISCONNECTED";
    if (!client) return;

    try {
      // Closing Chrome normally lets it finish writing the saved login.
      await Promise.race([client.destroy(), new Promise((resolve) => setTimeout(resolve, 8_000))]);
    } catch {
      // Already closed.
    }
    try {
      const chrome = client.pupBrowser?.process();
      if (chrome && chrome.exitCode === null) chrome.kill("SIGKILL");
    } catch {
      // Already gone.
    }
  }

  /**
   * Logs out for the desktop app's quit question. When WhatsApp is not connected
   * (still starting, or closed to save memory), it first reconnects with the saved
   * login, because only a connected session can unlink itself on the phone.
   */
  async logOut(): Promise<{ unlinkedOnPhone: boolean }> {
    this.sleeping = false;
    if (this.status !== "CONNECTED" && existsSync(LINKED_MARKER)) {
      if (!this.initialization) void this.connect();
      // A QR or code request means the saved login no longer works: nothing to unlink.
      await this.waitForStatus(
        (status) => status === "CONNECTED" || status === "QR_REQUIRED" || status === "CODE_REQUIRED" || status === "ERROR",
        LOGOUT_RECONNECT_MS,
      );
    }
    // WhatsApp refused the saved login, so the phone has already dropped this computer.
    const alreadyUnlinked = this.status === "QR_REQUIRED" || this.status === "CODE_REQUIRED";
    const unlinked = await this.disconnect();
    return { unlinkedOnPhone: unlinked || alreadyUnlinked };
  }

  /** Closes Chrome while the desktop window is hidden and nothing is sending. */
  async sleep(): Promise<void> {
    if (this.sleeping || !this.client) return;
    this.sleeping = true;
    await this.shutdown();
  }

  /** Reconnects with the saved login after sleep(). */
  wake(): void {
    if (!this.sleeping) return;
    this.sleeping = false;
    this.resumeAttempted = false;
    this.resumeIfLinked();
  }

  getSnapshot(): ConnectionSnapshot {
    return {
      status: this.status,
      error: this.error,
      hasQr: Boolean(this.qrDataUrl),
      ...(this.status === "CODE_REQUIRED" && this.pairingCode ? { pairingCode: this.pairingCode } : {}),
    };
  }

  getQrDataUrl(): string | null {
    return this.qrDataUrl;
  }

  /**
   * Sends the message to one contact. With files, each file is its own WhatsApp
   * message: the text is the caption of the first, and the others follow after a
   * short pause. Images and videos show in the chat; other files arrive as documents.
   */
  async sendMessage(phone: string, message: string, attachments: Attachment[] = []): Promise<void> {
    if (this.status !== "CONNECTED" || !this.client) {
      throw new Error("WhatsApp is not connected.");
    }

    const client = this.client;
    const recipientId = await this.resolveRecipientId(client, phone);
    if (!recipientId) {
      throw new Error(
        `The number ${phone} is not registered on WhatsApp. Check the number in Imported contacts.`,
      );
    }

    let sentFiles = 0;
    try {
      if (attachments.length === 0) {
        await client.sendMessage(recipientId, message);
      }
      for (const [index, attachment] of attachments.entries()) {
        if (index > 0) await new Promise((resolve) => setTimeout(resolve, 2_000 + Math.random() * 2_000));
        const media = new MessageMedia(attachment.mimetype, attachment.data, attachment.filename);
        await client.sendMessage(recipientId, media, {
          ...(index === 0 && message ? { caption: message } : {}),
          ...(attachment.kind === "document" ? { sendMediaAsDocument: true } : {}),
        });
        sentFiles += 1;
      }
    } catch (error) {
      // Say what already arrived, so nobody is sent the same file twice by hand.
      const partly =
        sentFiles > 0 ? ` ${sentFiles} of ${attachments.length} files had already been sent to this contact.` : "";
      if (this.isTransientFrameError(error)) {
        throw new Error(
          `WhatsApp Web reloaded while sending. Wait a moment and retry this recipient; the app will not auto-retry to avoid a duplicate message.${partly}`,
        );
      }
      if (partly) throw new Error(`${this.errorMessage(error)}${partly}`);
      throw error;
    }
  }

  private createClient(phoneNumber: string | null, web: WebVersionOptions): Client {
    const browser = browserExecutable();
    const identity = linkedDeviceIdentity(process.platform, browser);
    const client = new Client({
      // Shown in the phone's Linked devices list, for example "Edge (Windows)".
      userAgent: identity.userAgent,
      deviceName: identity.deviceName,
      browserName: identity.browserName,
      // Runs the tested WhatsApp Web version, or the live one when it is unavailable.
      ...web,
      authStrategy: new LocalAuth({ clientId: SESSION_CLIENT_ID, dataPath: SESSION_DATA_PATH }),
      // With a phone number the library asks WhatsApp for a login code instead of a QR.
      ...(phoneNumber
        ? { pairWithPhoneNumber: { phoneNumber, showNotification: true, intervalMs: PAIRING_CODE_REFRESH_MS } }
        : {}),
      // The first load of WhatsApp Web on a fresh profile can take longer than the
      // library's 30-second default, which makes connect fail with a timeout.
      authTimeoutMs: 120_000,
      puppeteer: {
        headless: true,
        executablePath: browser,
        // Chrome does not get the app's password, secret or desktop token.
        env: browserEnvironment(),
        args: [
          // Chrome's sandbox only fails on Linux servers running as root.
          ...(process.platform === "linux" ? ["--no-sandbox", "--disable-setuid-sandbox"] : []),
          "--hide-crash-restore-bubble",
          // Skip Chrome features WhatsApp Web does not need, so it starts faster.
          "--no-first-run",
          "--no-default-browser-check",
          "--disable-extensions",
          "--disable-gpu",
          "--disable-dev-shm-usage",
        ],
      },
    });

    client.on("qr", async (qr) => {
      // Newer WhatsApp Web pages paint a QR in a format the library does not build,
      // and phones do not accept the library's one. The page's own QR is shown instead.
      if (this.paintedQrClient === client) return;
      const painted = await this.readPaintedQr(client);
      if (this.client !== client || this.paintedQrClient === client) return;
      if (painted) this.paintedQrClient = client;
      this.status = "QR_REQUIRED";
      this.error = undefined;
      try {
        this.qrDataUrl = await QRCode.toDataURL(painted || qr, { margin: 1, width: 320 });
      } catch (error) {
        this.status = "ERROR";
        this.error = `Unable to render QR code: ${this.errorMessage(error)}`;
      }
    });

    client.on("code", (code: string) => {
      if (this.client === client) this.showPairingCode(code);
    });

    client.on("authenticated", () => {
      if (this.client !== client) return;
      this.waitForLogin(client);
    });

    client.on("ready", () => {
      this.clearAuthTimer();
      this.authRetried = false;
      this.status = "CONNECTED";
      this.error = undefined;
      this.qrDataUrl = null;
      this.pairingCode = null;
      this.initialization = null;
      this.loginPageClient = null;
      this.setLinked(true);
      const user = client.info?.wid?.user;
      if (!user) return;
      void client
        .getCountryCode(user)
        .then((countryCode) => {
          this.accountCountryCode = countryCode;
        })
        .catch(() => {
          // The value is fetched again during recipient lookup if needed.
        });
    });

    client.on("auth_failure", (message) => {
      this.clearAuthTimer();
      this.status = "ERROR";
      this.error = `Authentication failed: ${message}`;
      this.qrDataUrl = null;
      this.pairingCode = null;
      this.initialization = null;
    });

    client.on("disconnected", (reason) => {
      if (this.client === client) this.clearAuthTimer();
      // Close this Chrome; otherwise it stays running and blocks the next connect.
      void client.destroy().catch(() => undefined);
      // WhatsApp ended the link (for example from the phone), so the saved login is gone.
      if (String(reason) === "LOGOUT") this.setLinked(false);
      this.status = "DISCONNECTED";
      this.error = `WhatsApp disconnected: ${String(reason)}`;
      this.qrDataUrl = null;
      this.pairingCode = null;
      this.accountCountryCode = "";
      this.client = null;
      this.initialization = null;
    });

    return client;
  }

  private showPairingCode(code: string): void {
    this.pairingCode = code;
    this.qrDataUrl = null;
    this.status = "CODE_REQUIRED";
    this.error = undefined;
  }

  /**
   * WhatsApp Web sometimes opens a newer login page at /login/ where the library
   * never emits a QR code or login code. Read the QR from the page instead, as the
   * QR element carries it in its data-ref attribute, or ask the page's own linking
   * module for a login code.
   */
  private watchLoginPage(client: Client): void {
    let lastRef = "";
    let codeRequestedAt = 0;
    const timer = setInterval(async () => {
      if (
        this.client !== client ||
        (this.status !== "STARTING" && this.status !== "QR_REQUIRED" && this.status !== "CODE_REQUIRED")
      ) {
        clearInterval(timer);
        return;
      }
      const page = client.pupPage;
      if (!page) return;

      try {
        await this.closeExtraWhatsAppTabs(client);
      } catch {
        // Tabs can close or navigate while we look at them.
      }

      const phoneNumber = this.pairingPhone;
      if (phoneNumber) {
        if (Date.now() - codeRequestedAt < PAIRING_CODE_REFRESH_MS) return;
        let onLoginPage: boolean;
        try {
          onLoginPage = await page.evaluate(() => location.pathname.startsWith("/login"));
        } catch {
          return; // The page is navigating; check again on the next tick.
        }
        // On the main page the library requests the code itself.
        if (!onLoginPage || this.client !== client) return;

        codeRequestedAt = Date.now();
        this.loginPageClient = client;
        try {
          const code = await page.evaluate(async (phone) => {
            type LinkingApi = {
              setPairingType(type: string): void;
              initializeAltDeviceLinking(): Promise<void>;
              startAltLinkingFlow(phone: string, showNotification: boolean): Promise<string>;
            };
            const whatsAppRequire = (window as unknown as { require(name: string): LinkingApi }).require;
            const api = whatsAppRequire("WAWebAltDeviceLinkingApi");
            api.setPairingType("ALT_DEVICE_LINKING");
            await api.initializeAltDeviceLinking();
            return api.startAltLinkingFlow(phone, true);
          }, phoneNumber);
          if (this.client === client && typeof code === "string" && code) this.showPairingCode(code);
        } catch (error) {
          clearInterval(timer);
          await this.fail(client, `WhatsApp did not give a login code: ${this.errorMessage(error)}`);
        }
        return;
      }

      let found: { ref: string; onLoginPage: boolean };
      try {
        found = await page.evaluate(() => ({
          ref: document.querySelector("[data-ref]")?.getAttribute("data-ref") ?? "",
          onLoginPage: location.pathname.startsWith("/login"),
        }));
      } catch {
        return; // The page is navigating; check again on the next tick.
      }
      if (this.client !== client) return;
      const { ref } = found;

      if (!ref) {
        if (lastRef) {
          // The QR went away: usually because it was scanned. If linking then stalls,
          // the login timeout retries once and then says what to do.
          clearInterval(timer);
          this.waitForLogin(client);
        }
        return;
      }
      if (ref === lastRef) return;

      lastRef = ref;
      this.paintedQrClient = client;
      if (found.onLoginPage) this.loginPageClient = client;
      try {
        this.qrDataUrl = await QRCode.toDataURL(ref, { margin: 1, width: 320 });
        this.status = "QR_REQUIRED";
        this.error = undefined;
      } catch (error) {
        clearInterval(timer);
        await this.fail(client, `Unable to render QR code: ${this.errorMessage(error)}`);
      }
    }, 1000);
  }

  private async readPaintedQr(client: Client): Promise<string> {
    try {
      return (
        (await client.pupPage?.evaluate(
          () => document.querySelector("[data-ref]")?.getAttribute("data-ref") ?? "",
        )) ?? ""
      );
    } catch {
      return "";
    }
  }

  /** Shows that the QR was scanned, and gives WhatsApp a limited time to finish logging in. */
  private waitForLogin(client: Client): void {
    if (this.status === "CONNECTED") return;
    this.status = "AUTHENTICATING";
    this.error = undefined;
    this.qrDataUrl = null;
    this.pairingCode = null;
    this.clearAuthTimer();
    this.authTimer = setTimeout(() => void this.loginStalled(client), AUTH_TIMEOUT_MS);
  }

  /** Retries a stalled login once, which reuses the saved login; then gives up with a clear message. */
  private async loginStalled(client: Client): Promise<void> {
    this.authTimer = null;
    if (this.client !== client || this.status !== "AUTHENTICATING") return;

    if (this.authRetried) {
      await this.fail(client, AUTH_STALLED_MESSAGE);
      return;
    }
    this.authRetried = true;
    await this.fail(client, AUTH_STALLED_MESSAGE);
    // Unless something else happened meanwhile, try once more with the saved login.
    if (this.client === null && this.error === AUTH_STALLED_MESSAGE) await this.connect({}, true);
  }

  private clearAuthTimer(): void {
    if (this.authTimer) clearTimeout(this.authTimer);
    this.authTimer = null;
  }

  /**
   * Chrome reopens the tabs of a profile that was not closed cleanly. Old WhatsApp
   * tabs then block the new one with "WhatsApp is open in another window", and no
   * QR code appears. The saved tabs hold no WhatsApp login data.
   */
  private clearRestoredTabs(): void {
    try {
      rmSync(path.join(SESSION_PROFILE_DIR, "Default", "Sessions"), { recursive: true, force: true });
    } catch {
      // Nothing to clear.
    }
  }

  /** Keeps a single WhatsApp tab, and takes over if WhatsApp says another one is active. */
  private async closeExtraWhatsAppTabs(client: Client): Promise<void> {
    const page = client.pupPage;
    const browser = client.pupBrowser;
    if (!page || !browser) return;

    for (const other of await browser.pages()) {
      if (other !== page && other.url().startsWith("https://web.whatsapp.com")) {
        await other.close().catch(() => undefined);
      }
    }

    await page.evaluate(() => {
      if (!document.body?.innerText.includes("open in another window")) return;
      const useHere = [...document.querySelectorAll<HTMLElement>("button, [role=button]")].find(
        (element) => element.innerText.trim() === "Use here",
      );
      useHere?.click();
    });
  }

  private setLinked(linked: boolean): void {
    try {
      if (linked) writeFileSync(LINKED_MARKER, new Date().toISOString());
      else rmSync(LINKED_MARKER, { force: true });
    } catch {
      // Only affects reconnecting after a restart.
    }
  }

  /** Closes the headless browser, so it does not keep the session folder locked. */
  private async fail(client: Client, message: string): Promise<void> {
    try {
      await client.destroy();
    } catch {
      // The browser may already be gone.
    }
    if (this.client !== client) return;
    this.status = "ERROR";
    this.error = message;
    this.qrDataUrl = null;
    this.pairingCode = null;
    this.initialization = null;
    this.client = null;
    this.loginPageClient = null;
    this.paintedQrClient = null;
    this.clearAuthTimer();
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private async resolveRecipientId(client: Client, phone: string): Promise<string | null> {
    const maximumAttempts = 3;

    for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
      try {
        if (!this.accountCountryCode) {
          const user = client.info?.wid?.user;
          if (!user) throw new Error("WhatsApp is still loading your account. Wait a moment and try again.");
          this.accountCountryCode = await client.getCountryCode(user);
        }

        for (const candidate of recipientNumberCandidates(phone, this.accountCountryCode)) {
          const numberId = await client.getNumberId(candidate);
          if (numberId) return numberId._serialized;
        }
        return null;
      } catch (error) {
        if (!this.isTransientFrameError(error)) throw error;
        if (attempt === maximumAttempts) {
          throw new Error("WhatsApp Web is still reloading. Wait a moment and try sending again.");
        }
        await new Promise((resolve) => setTimeout(resolve, attempt * 500));
      }
    }

    return null;
  }

  private isTransientFrameError(error: unknown): boolean {
    return /detached frame|execution context was destroyed|target closed|session closed/i.test(
      this.errorMessage(error),
    );
  }
}
