import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { PINNED_WEB_VERSION, chooseWebVersion, prepareWebVersion } from "./whatsapp-web-version";

const SOON = new Date(`${PINNED_WEB_VERSION.released}T12:00:00Z`);
const PAGE = '<!DOCTYPE html><script src="https://static.whatsapp.net/a.js"></script>';
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const page = (text: string) => vi.fn(async () => ({ ok: true, text: async () => text }));

describe("chooseWebVersion", () => {
  it("uses the pinned version by default, at a fixed commit and hash", () => {
    for (const setting of [undefined, "", "pinned", "nonsense"]) {
      const choice = chooseWebVersion(setting, SOON);
      expect(choice).toMatchObject({ kind: "archive", version: PINNED_WEB_VERSION.version, sha256: PINNED_WEB_VERSION.sha256 });
      expect(choice.kind === "archive" && choice.url).toContain(`/${PINNED_WEB_VERSION.commit}/`);
    }
  });

  it("uses the live page when asked, or once the pin is too old", () => {
    expect(chooseWebVersion("latest", SOON)).toEqual({ kind: "live" });
    expect(chooseWebVersion(undefined, new Date("2027-12-01"))).toEqual({ kind: "live" });
  });

  it("loads another version from the archive when one is set", () => {
    expect(chooseWebVersion(" 2.3000.1060786393-alpha ", SOON)).toEqual({
      kind: "archive",
      version: "2.3000.1060786393-alpha",
      url: "https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/2.3000.1060786393-alpha.html",
    });
  });

  it("ignores values that could change the download address", () => {
    expect(chooseWebVersion("../../evil", SOON)).toMatchObject({ version: PINNED_WEB_VERSION.version });
  });
});

describe("prepareWebVersion", () => {
  const choice = (sha256?: string) => ({ kind: "archive" as const, version: "2.3000.1", url: "https://x/2.3000.1.html", sha256 });

  it("downloads a page once, then reuses it", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wa-web-"));
    const fetchPage = page(PAGE);
    const expected = { webVersion: "2.3000.1", webVersionCache: { type: "local", path: dir, strict: false } };

    expect(await prepareWebVersion(choice(hash(PAGE)), dir, fetchPage)).toEqual(expected);
    expect(readFileSync(path.join(dir, "2.3000.1.html"), "utf8")).toBe(PAGE);
    expect(await prepareWebVersion(choice(hash(PAGE)), dir, fetchPage)).toEqual(expected);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("falls back to the live page when the hash does not match", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wa-web-"));
    writeFileSync(path.join(dir, "2.3000.1.html"), `${PAGE}<script>steal()</script>`);
    const result = await prepareWebVersion(choice(hash(PAGE)), dir, page(`${PAGE}<script>steal()</script>`));
    expect(result).toEqual({ webVersionCache: { type: "none" } });
  });

  it("falls back to the live page when the download fails", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wa-web-"));
    const offline = vi.fn(async () => {
      throw new Error("offline");
    });
    expect(await prepareWebVersion(choice(), dir, offline)).toEqual({ webVersionCache: { type: "none" } });
    expect(await prepareWebVersion(choice(), dir, page("Not found"))).toEqual({ webVersionCache: { type: "none" } });
  });

  it("does nothing for the live page", async () => {
    const fetchPage = page(PAGE);
    expect(await prepareWebVersion({ kind: "live" }, "/nowhere", fetchPage)).toEqual({ webVersionCache: { type: "none" } });
    expect(fetchPage).not.toHaveBeenCalled();
  });
});
