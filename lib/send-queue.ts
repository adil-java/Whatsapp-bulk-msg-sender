import "server-only";

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getBatchPauseMs, getBatchSize, getDailyMessageLimit } from "@/lib/config";
import { getDataDir } from "@/lib/data-dir";
import { SendPacer } from "@/lib/send-pacer";

// Kept next to the WhatsApp session so the daily limit survives a restart.
const HISTORY_FILE = path.join(getDataDir(), "send-history.json");

function loadHistory(): number[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(HISTORY_FILE, "utf8"));
    return Array.isArray(parsed)
      ? parsed.filter((value): value is number => typeof value === "number").sort((a, b) => a - b)
      : [];
  } catch {
    return [];
  }
}

function saveHistory(history: number[]): void {
  try {
    mkdirSync(path.dirname(HISTORY_FILE), { recursive: true });
    writeFileSync(HISTORY_FILE, JSON.stringify(history));
  } catch (error) {
    console.error("Unable to save send history", error);
  }
}

const globalForSendQueue = globalThis as typeof globalThis & { sendPacer?: SendPacer };

// One pacer for the whole server, shared across hot reloads, so two campaigns
// can never send at the same time.
export const sendPacer =
  globalForSendQueue.sendPacer ??
  (globalForSendQueue.sendPacer = new SendPacer({
    limits: () => ({
      batchSize: getBatchSize(),
      batchPauseMs: getBatchPauseMs(),
      dailyLimit: getDailyMessageLimit(),
    }),
    history: loadHistory(),
    onHistoryChange: saveHistory,
  }));
