import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionToken, isAuthConfigured, isValidSessionToken, passwordMatches } from "./auth";

describe("auth", () => {
  beforeEach(() => {
    vi.stubEnv("APP_PASSWORD", "correct horse battery staple");
    vi.stubEnv("AUTH_SECRET", "a".repeat(64));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("accepts only the configured password", async () => {
    expect(await passwordMatches("correct horse battery staple")).toBe(true);
    expect(await passwordMatches("wrong")).toBe(false);
    expect(await passwordMatches("")).toBe(false);
  });

  it("accepts its own session tokens and rejects tampered ones", async () => {
    const token = await createSessionToken();
    expect(await isValidSessionToken(token)).toBe(true);
    expect(await isValidSessionToken(undefined)).toBe(false);
    expect(await isValidSessionToken("garbage")).toBe(false);

    const [expiresAt, signature] = token.split(".");
    expect(await isValidSessionToken(`${Number(expiresAt) + 1000}.${signature}`)).toBe(false);
    expect(await isValidSessionToken(`${expiresAt}.${signature.replace(/.$/, "0")}0`)).toBe(false);
  });

  it("rejects expired tokens", async () => {
    vi.useFakeTimers();
    const token = await createSessionToken();
    vi.advanceTimersByTime(8 * 24 * 60 * 60 * 1000);
    expect(await isValidSessionToken(token)).toBe(false);
  });

  it("signs everyone out when the password changes", async () => {
    const token = await createSessionToken();
    vi.stubEnv("APP_PASSWORD", "a new password");
    expect(await isValidSessionToken(token)).toBe(false);
  });

  it("refuses everything when login is not set up", async () => {
    vi.stubEnv("AUTH_SECRET", "short");
    expect(isAuthConfigured()).toBe(false);
    expect(await passwordMatches("correct horse battery staple")).toBe(false);
  });
});
