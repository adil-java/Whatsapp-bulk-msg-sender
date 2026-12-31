import { NextResponse } from "next/server";
import { campaigns } from "@/lib/campaigns";
import { getMaxRecipients, parseMessageDelayMs, requireConsent } from "@/lib/config";
import { parseAttachment } from "@/lib/attachment";
import { normalizeRecipientList } from "@/lib/recipients";
import { whatsapp } from "@/lib/whatsapp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every campaign, newest first. */
export async function GET() {
  return NextResponse.json(campaigns.list());
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      recipients?: unknown;
      message?: unknown;
      delaySeconds?: unknown;
      consentConfirmed?: unknown;
      attachment?: unknown;
    };
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const attachment = parseAttachment(body.attachment);
    if (!message && !attachment) throw new Error("Add a message or an attachment.");
    if (whatsapp.getSnapshot().status !== "CONNECTED") throw new Error("WhatsApp is not connected.");

    requireConsent(body.consentConfirmed);
    const recipients = normalizeRecipientList(body.recipients, getMaxRecipients());
    const delayMs = parseMessageDelayMs(body.delaySeconds);
    const campaign = campaigns.start(recipients, message, delayMs, attachment);
    return NextResponse.json(campaign, { status: 202 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to send message." },
      { status: 400 },
    );
  }
}
