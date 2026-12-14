import { describe, expect, it } from "vitest";
import { browserEnvironment, findBrowserExecutable, linkedDeviceIdentity } from "./browser-path";

describe("findBrowserExecutable", () => {
  it("uses CHROME_PATH when it exists", () => {
    expect(findBrowserExecutable({ CHROME_PATH: "/x/chrome" }, "linux", (f) => f === "/x/chrome")).toBe("/x/chrome");
  });

  it("finds Chrome before Edge on Windows", () => {
    const env = { PROGRAMFILES: "C:\\Program Files", LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local" };
    const found = findBrowserExecutable(env, "win32", (f) => f.endsWith("chrome.exe") || f.endsWith("msedge.exe"));
    expect(found).toBe("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
  });

  it("falls back to Edge on Windows", () => {
    const env = { "PROGRAMFILES(X86)": "C:\\Program Files (x86)" };
    expect(findBrowserExecutable(env, "win32", (f) => f.endsWith("msedge.exe"))).toBe(
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    );
  });

  it("falls back to puppeteer's Chrome in the desktop app", () => {
    const chrome = "/cache/puppeteer/chrome";
    expect(findBrowserExecutable({ DESKTOP_TOKEN: "t" }, "darwin", (f) => f === chrome, chrome)).toBe(chrome);
    expect(findBrowserExecutable({ DESKTOP_TOKEN: "t" }, "darwin", () => false, chrome)).toBeUndefined();
  });

  it("leaves development on puppeteer's own Chrome", () => {
    expect(findBrowserExecutable({}, "darwin", () => true)).toBeUndefined();
  });
});

describe("browserEnvironment", () => {
  it("drops the app's secrets", () => {
    const env = browserEnvironment({ PATH: "/bin", DESKTOP_TOKEN: "t", APP_PASSWORD: "p", AUTH_SECRET: "s" });
    expect(env).toEqual({ PATH: "/bin" });
  });
});

describe("linkedDeviceIdentity", () => {
  it("reports the real system", () => {
    expect(linkedDeviceIdentity("win32").deviceName).toBe("Windows");
    expect(linkedDeviceIdentity("win32").userAgent).toContain("Windows NT 10.0");
    expect(linkedDeviceIdentity("darwin").userAgent).toContain("Macintosh");
    const edge = linkedDeviceIdentity("win32", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe");
    expect(edge.browserName).toBe("Edge");
    expect(edge.userAgent).toContain("Edg/");
    expect(linkedDeviceIdentity("win32").browserName).toBe("Chrome");
  });
});
