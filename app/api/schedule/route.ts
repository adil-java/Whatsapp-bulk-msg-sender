import { NextResponse } from "next/server";
import { getMaxRecipients, parseMessageDelayMs, requireConsent } from "@/lib/config";
import { resolveCampaignFiles } from "@/lib/campaign-files";
import { normalizeRecipientList } from "@/lib/recipients";
import { parseFutureSchedule } from "@/lib/schedule-time";
import { scheduler } from "@/lib/scheduler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(scheduler.list());
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      recipients?: unknown;
      message?: unknown;
      scheduledAt?: unknown;
      delaySeconds?: unknown;
      consentConfirmed?: unknown;
      files?: unknown;
    };

    const message = typeof body.message === "string" ? body.message.trim() : "";

    requireConsent(body.consentConfirmed);
    const files = resolveCampaignFiles(body.files, normalizeRecipientList(body.recipients, getMaxRecipients()));
    const hasFiles = files.shared.length > 0 || files.recipients.some((recipient) => recipient.fileId);
    if (!message && !hasFiles) throw new Error("Add a message or a file.");
    const delayMs = parseMessageDelayMs(body.delaySeconds);
    const scheduledAt = parseFutureSchedule(body.scheduledAt);
    const entry = scheduler.schedule(files.recipients, message, scheduledAt, delayMs, files.shared);
    return NextResponse.json(entry, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to schedule campaign." },
      { status: 400 },
    );
  }
}
