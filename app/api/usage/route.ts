import { NextResponse } from "next/server";
import { getBatchPauseMs, getBatchSize, getDailyMessageLimit } from "@/lib/config";
import type { SendingUsage } from "@/lib/estimate";
import { sendPacer } from "@/lib/send-queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Messages sent in the last 24 hours and the sending limits, for the page. */
export async function GET() {
  const usage: SendingUsage = {
    sentToday: sendPacer.sentInLastDay(),
    dailyLimit: getDailyMessageLimit(),
    batchSize: getBatchSize(),
    batchPauseSeconds: Math.round(getBatchPauseMs() / 1000),
  };
  return NextResponse.json(usage);
}
