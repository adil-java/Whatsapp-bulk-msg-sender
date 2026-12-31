import { NextResponse } from "next/server";
import { parseAttachment } from "@/lib/attachment";
import { saveFile } from "@/lib/file-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Stores one file for a campaign; the campaign then refers to it by id. */
export async function POST(request: Request) {
  try {
    const attachment = parseAttachment(await request.json());
    if (!attachment) throw new Error("Choose a file.");
    return NextResponse.json(saveFile(attachment), { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to store the file." },
      { status: 400 },
    );
  }
}
