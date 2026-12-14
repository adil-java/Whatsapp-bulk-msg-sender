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
