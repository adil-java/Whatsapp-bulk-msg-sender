import "server-only";

import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Attachment, AttachmentKind } from "@/lib/attachment-limits";
import { getDataDir } from "@/lib/data-dir";

/**
 * Files for campaigns, kept on disk instead of in memory, so a campaign where each
 * contact gets their own file does not have to fit in memory or in one request.
 * Campaigns do not survive a restart, so neither do their files.
 */

export type StoredFile = {
  id: string;
  filename: string;
  mimetype: string;
  kind: AttachmentKind;
  size: number;
};

const UPLOAD_DIR = path.join(getDataDir(), "uploads");
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const globalForFiles = globalThis as typeof globalThis & { uploadsCleared?: boolean };
if (!globalForFiles.uploadsCleared) {
  globalForFiles.uploadsCleared = true;
  // Left over from before the app was last closed.
  rmSync(UPLOAD_DIR, { recursive: true, force: true });
}

function filePath(id: string, suffix: "data" | "json"): string {
  // Only ids made here are accepted, so a request cannot reach other files.
  if (!ID_PATTERN.test(id)) throw new Error("Unknown file.");
  return path.join(UPLOAD_DIR, `${id}.${suffix}`);
}

export function saveFile(attachment: Attachment): StoredFile {
  const id = randomUUID();
  const bytes = Buffer.from(attachment.data, "base64");
  const stored: StoredFile = {
    id,
    filename: attachment.filename,
    mimetype: attachment.mimetype,
    kind: attachment.kind,
    size: bytes.length,
  };
  mkdirSync(UPLOAD_DIR, { recursive: true });
  writeFileSync(filePath(id, "data"), bytes);
  writeFileSync(filePath(id, "json"), JSON.stringify(stored));
  return stored;
}

/** The file's details, or throws when it is unknown or was deleted. */
export function fileInfo(id: unknown): StoredFile {
  if (typeof id !== "string") throw new Error("Unknown file.");
  try {
    const stored = JSON.parse(readFileSync(filePath(id, "json"), "utf8")) as StoredFile;
    statSync(filePath(id, "data"));
    return stored;
  } catch {
    // For example after the app was restarted between choosing and sending.
    throw new Error("A chosen file is no longer available, for example because the app was restarted. Choose the files again and resend.");
  }
}

/** The file's contents, read when it is about to be sent. */
export function loadFile(id: string): Attachment {
  const stored = fileInfo(id);
  return {
    data: readFileSync(filePath(id, "data")).toString("base64"),
    mimetype: stored.mimetype,
    filename: stored.filename,
    kind: stored.kind,
  };
}

export function deleteFiles(ids: Iterable<string | undefined>): void {
  for (const id of ids) {
    if (!id || !ID_PATTERN.test(id)) continue;
    rmSync(filePath(id, "data"), { force: true });
    rmSync(filePath(id, "json"), { force: true });
  }
}
