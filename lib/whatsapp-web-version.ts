import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { WebCacheOptions } from "whatsapp-web.js";

/**
 * The WhatsApp Web version this release was tested with. WhatsApp changes
 * WhatsApp Web often, and a change can stop linking or sending; running a tested
 * version avoids most of those breaks.
 *
 * The page comes from the wppconnect-team/wa-version archive at a fixed commit,
 * and is used only if its SHA-256 matches, so nobody can change it afterwards.
 */
export const PINNED_WEB_VERSION = {
  version: "2.3000.1060814934-alpha",
  commit: "4025786b117e385bdbe9121bb7157b60c8d0169c",
  sha256: "db470b649dffda2d84ac44b6ff8e9c5690c80e6d289e44deb0d7ffd1d3c08fdf",
  released: "2026-12-26",
} as const;

const ARCHIVE_URL = "https://raw.githubusercontent.com/wppconnect-team/wa-version";
// WhatsApp stops accepting a version about two months after its release. Switch
// to the live page a little before that, so an old app keeps working.
const PIN_LIFETIME_DAYS = 55;
const VERSION_PATTERN = /^2\.\d{4}\.\d{6,12}(-alpha|-beta)?$/;
const DOWNLOAD_TIMEOUT_MS = 20_000;

export type WebVersionChoice =
  | { kind: "live" }
  | { kind: "archive"; version: string; url: string; sha256?: string };

export type WebVersionOptions = { webVersion?: string; webVersionCache: WebCacheOptions };

/**
 * Picks the WhatsApp Web version from the WHATSAPP_WEB_VERSION setting:
 * empty or "pinned" uses the tested version, "latest" uses whatever WhatsApp
 * serves today, and a version number loads that version from the archive.
 */
export function chooseWebVersion(setting: string | undefined, now: Date): WebVersionChoice {
  const value = (setting ?? "").trim();
  const lower = value.toLowerCase();

  if (lower === "latest" || lower === "live") return { kind: "live" };

  if (VERSION_PATTERN.test(value) && value !== PINNED_WEB_VERSION.version) {
    return { kind: "archive", version: value, url: `${ARCHIVE_URL}/main/html/${value}.html` };
  }

  const expires = Date.parse(`${PINNED_WEB_VERSION.released}T00:00:00Z`) + PIN_LIFETIME_DAYS * 86_400_000;
  if (now.getTime() > expires) return { kind: "live" };

  return {
    kind: "archive",
    version: PINNED_WEB_VERSION.version,
    url: `${ARCHIVE_URL}/${PINNED_WEB_VERSION.commit}/html/${PINNED_WEB_VERSION.version}.html`,
    sha256: PINNED_WEB_VERSION.sha256,
  };
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function looksLikeWhatsAppPage(html: string): boolean {
  return html.startsWith("<!DOCTYPE html>") && html.includes("https://static.whatsapp.net/");
}

/**
 * Makes the chosen version available to the library: downloads it once into
 * cacheDir and checks it. Anything that goes wrong falls back to the live page,
 * so a missing archive never stops the app from connecting.
 */
export async function prepareWebVersion(
  choice: WebVersionChoice,
  cacheDir: string,
  fetchPage: (url: string, signal: AbortSignal) => Promise<{ ok: boolean; text(): Promise<string> }> = (url, signal) =>
    fetch(url, { signal }),
): Promise<WebVersionOptions> {
  const live: WebVersionOptions = { webVersionCache: { type: "none" } };
  if (choice.kind === "live") return live;

  const file = path.join(cacheDir, `${choice.version}.html`);
  const usable = (html: string) => looksLikeWhatsAppPage(html) && (!choice.sha256 || sha256(html) === choice.sha256);
  const local: WebVersionOptions = {
    webVersion: choice.version,
    webVersionCache: { type: "local", path: cacheDir, strict: false },
  };

  try {
    if (usable(readFileSync(file, "utf8"))) return local;
  } catch {
    // Not downloaded yet.
  }

  try {
    const response = await fetchPage(choice.url, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS));
    if (!response.ok) return live;
    const html = await response.text();
    if (!usable(html)) return live;
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(file, html);
    return local;
  } catch {
    return live;
  }
}
