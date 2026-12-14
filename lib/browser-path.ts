import { existsSync } from "node:fs";
import path from "node:path";

type Env = Record<string, string | undefined>;

/**
 * Finds a Chrome (or Edge) to run WhatsApp Web in. The desktop app does not ship
 * a browser, so it uses the one installed on the computer. Returns undefined to
 * let puppeteer use its own downloaded Chrome (the normal case in development).
 */
export function findBrowserExecutable(
  env: Env = process.env,
  platform: NodeJS.Platform = process.platform,
  exists: (file: string) => boolean = existsSync,
  puppeteerChrome?: string,
): string | undefined {
  const configured = env.CHROME_PATH?.trim();
  if (configured && exists(configured)) return configured;

  const candidates: string[] = [];
  if (platform === "win32") {
    const roots = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter(
      (root): root is string => Boolean(root),
    );
    for (const root of roots) {
      candidates.push(path.win32.join(root, "Google", "Chrome", "Application", "chrome.exe"));
    }
    for (const root of roots) {
      candidates.push(path.win32.join(root, "Microsoft", "Edge", "Application", "msedge.exe"));
    }
  } else if (platform === "darwin") {
    for (const root of ["/Applications", env.HOME && path.join(env.HOME, "Applications")]) {
      if (!root) continue;
      candidates.push(
        path.join(root, "Google Chrome.app/Contents/MacOS/Google Chrome"),
        path.join(root, "Microsoft Edge.app/Contents/MacOS/Microsoft Edge"),
      );
    }
  }

  // Development uses puppeteer's own Chrome. Desktop builds use the installed
  // browser, or puppeteer's Chrome if this computer has downloaded one.
  if (!env.DESKTOP_TOKEN && platform !== "win32") return undefined;
  const installed = candidates.find((file) => exists(file));
  if (installed) return installed;
  return puppeteerChrome && exists(puppeteerChrome) ? puppeteerChrome : undefined;
}

/** Environment for the browser: everything except the app's own secrets. */
export function browserEnvironment(env: Env = process.env): Env {
  const clean: Env = {};
  for (const [key, value] of Object.entries(env)) {
    if (/^(DESKTOP_TOKEN|APP_PASSWORD|AUTH_SECRET|NGROK_.*)$/i.test(key)) continue;
    clean[key] = value;
  }
  return clean;
}

/** What WhatsApp's "Linked devices" list shows for this computer: its real browser and system. */
export function linkedDeviceIdentity(
  platform: NodeJS.Platform = process.platform,
  browserPath?: string,
): { userAgent: string; deviceName: string; browserName: string } {
  const edge = /msedge|microsoft edge/i.test(browserPath ?? "");
  // A current Chrome version; the library's own default claims Chrome 101 on a Mac on every system.
  const engine = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36";
  const suffix = edge ? " Edg/146.0.0.0" : "";
  const browserName = edge ? "Edge" : "Chrome";
  if (platform === "win32") {
    return { userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${engine}${suffix}`, deviceName: "Windows", browserName };
  }
  if (platform === "darwin") {
    return { userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${engine}${suffix}`, deviceName: "Mac OS", browserName };
  }
  return { userAgent: `Mozilla/5.0 (X11; Linux x86_64) ${engine}${suffix}`, deviceName: "Linux", browserName };
}
