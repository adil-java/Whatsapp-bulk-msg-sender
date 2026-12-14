import { NextResponse, type NextRequest } from "next/server";
import {
  DESKTOP_COOKIE,
  SESSION_COOKIE,
  isAuthConfigured,
  isDesktopMode,
  isValidDesktopToken,
  isValidSessionToken,
} from "@/lib/auth";

// Pages and API routes reachable without signing in.
const PUBLIC_PATHS = new Set(["/login", "/api/auth/login"]);

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");

  if (isDesktopMode()) {
    if (isValidDesktopToken(request.cookies.get(DESKTOP_COOKIE)?.value)) {
      // There is no password in the desktop app.
      return pathname === "/login" ? NextResponse.redirect(new URL("/", request.url)) : NextResponse.next();
    }
    const message = "Open this app from the WhatsApp Campaign desktop app.";
    return isApi
      ? NextResponse.json({ error: message }, { status: 401 })
      : new NextResponse(message, { status: 401, headers: { "content-type": "text/plain; charset=utf-8" } });
  }

  if (!isAuthConfigured()) {
    // Fail closed: never serve the app without a password.
    const message = "Login is not set up. Add APP_PASSWORD and AUTH_SECRET (32+ characters) to .env and restart.";
    return isApi
      ? NextResponse.json({ error: message }, { status: 503 })
      : new NextResponse(message, { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
  }

  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();

  if (await isValidSessionToken(request.cookies.get(SESSION_COOKIE)?.value)) {
    return NextResponse.next();
  }

  if (isApi) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  // Everything except Next.js build and dev assets, and the favicon.
  matcher: ["/((?!_next/|favicon.ico).*)"],
};
