import { NextResponse } from "next/server";
import { whatsapp } from "@/lib/whatsapp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  // Opening the app reconnects a previously linked account without a new QR scan.
  whatsapp.resumeIfLinked();
  return NextResponse.json(whatsapp.getSnapshot());
}

