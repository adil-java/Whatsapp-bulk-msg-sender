import path from "node:path";

/**
 * Folder for the WhatsApp session, send history and link marker. The desktop app
 * sets WHATSAPP_DATA_DIR to its own data folder; otherwise it is ./sessions.
 */
export function getDataDir(): string {
  return process.env.WHATSAPP_DATA_DIR || path.join(process.cwd(), "sessions");
}
