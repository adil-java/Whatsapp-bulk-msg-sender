// Password login for the whole app. The password and signing secret live in .env:
//   APP_PASSWORD  the password you type on the login page
//   AUTH_SECRET   a long random value used to sign the login cookie
// Changing either one signs everybody out.

export const SESSION_COOKIE = "wa_session";
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

const encoder = new TextEncoder();

export const DESKTOP_COOKIE = "wa_desktop";

/**
 * In the desktop app, the window carries a random key that the app creates at
 * launch (DESKTOP_TOKEN), so no password is needed and other programs on the
 * computer cannot use the app.
 */
export function isDesktopMode(): boolean {
  return (process.env.DESKTOP_TOKEN?.length ?? 0) >= 32;
}

export function isValidDesktopToken(token: string | undefined): boolean {
  return isDesktopMode() && Boolean(token) && safeEqual(token ?? "", process.env.DESKTOP_TOKEN ?? "");
}

export function isAuthConfigured(): boolean {
  return Boolean(process.env.APP_PASSWORD) && (process.env.AUTH_SECRET?.length ?? 0) >= 32;
}

async function hmac(value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    // Including the password means a password change ends every existing session.
    encoder.encode(`${process.env.AUTH_SECRET}:${process.env.APP_PASSWORD}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Compares without stopping at the first difference, so timing reveals nothing. */
function safeEqual(a: string, b: string): boolean {
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    difference |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  }
  return difference === 0;
}

export async function passwordMatches(candidate: string): Promise<boolean> {
  if (!isAuthConfigured()) return false;
  // Compare signatures of both values, so the comparison length never depends on the input.
  const [expected, actual] = await Promise.all([
    hmac(`password:${process.env.APP_PASSWORD}`),
    hmac(`password:${candidate}`),
  ]);
  return safeEqual(expected, actual);
}

export async function createSessionToken(): Promise<string> {
  const expiresAt = Date.now() + SESSION_MAX_AGE_SECONDS * 1000;
  return `${expiresAt}.${await hmac(`session:${expiresAt}`)}`;
}

export async function isValidSessionToken(token: string | undefined): Promise<boolean> {
  if (!token || !isAuthConfigured()) return false;
  const [expiresAtText, signature] = token.split(".");
  const expiresAt = Number(expiresAtText);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now() || !signature) return false;
  return safeEqual(signature, await hmac(`session:${expiresAt}`));
}
