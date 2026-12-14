import { NextResponse } from "next/server";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  createSessionToken,
  passwordMatches,
} from "@/lib/auth";

export const runtime = "nodejs";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES_PER_CLIENT = 5;
// Also caps guesses overall, in case an attacker rotates IP addresses.
const MAX_FAILURES_TOTAL = 30;

const globalForLogin = globalThis as typeof globalThis & { loginFailures?: Map<string, number[]> };
const failures = globalForLogin.loginFailures ?? (globalForLogin.loginFailures = new Map<string, number[]>());

function recent(key: string, now: number): number[] {
  const list = (failures.get(key) ?? []).filter((time) => now - time < WINDOW_MS);
  failures.set(key, list);
  return list;
}

function clientKey(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

function isHttps(request: Request): boolean {
  return (
    request.headers.get("x-forwarded-proto") === "https" || new URL(request.url).protocol === "https:"
  );
}

export async function POST(request: Request) {
  const now = Date.now();
  const client = clientKey(request);
  if (
    recent(client, now).length >= MAX_FAILURES_PER_CLIENT ||
    recent("*", now).length >= MAX_FAILURES_TOTAL
  ) {
    return NextResponse.json(
      { error: "Too many wrong passwords. Try again in 15 minutes." },
      { status: 429 },
    );
  }

  let password = "";
  try {
    const body = (await request.json()) as { password?: unknown };
    if (typeof body.password === "string") password = body.password;
  } catch {
    // Treated as a wrong password below.
  }

  if (!(await passwordMatches(password))) {
    recent(client, now).push(now);
    recent("*", now).push(now);
    // Slow down guessing.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return NextResponse.json({ error: "Wrong password." }, { status: 401 });
  }

  failures.delete(client);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, await createSessionToken(), {
    httpOnly: true,
    secure: isHttps(request),
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  return response;
}
