import { NextResponse } from "next/server";
import { normalizePairingPhone } from "@/lib/pairing-phone";
import { whatsapp } from "@/lib/whatsapp";

export const runtime = "nodejs";

export async function POST(request: Request) {
  // Body: { method: "qr" } (the default) or { method: "code", phoneNumber: "923001234567" }.
  let phoneNumber: string | undefined;
  try {
    const body = (await request.json().catch(() => ({}))) as { method?: unknown; phoneNumber?: unknown };
    if (body.method === "code") phoneNumber = normalizePairingPhone(body.phoneNumber);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid phone number." },
      { status: 400 },
    );
  }

  try {
    await whatsapp.connect({ phoneNumber });
    return NextResponse.json(whatsapp.getSnapshot(), { status: 202 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to start WhatsApp." },
      { status: 500 },
    );
  }
}

