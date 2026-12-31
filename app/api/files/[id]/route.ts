import { NextResponse } from "next/server";
import { deleteFiles } from "@/lib/file-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Removes a file that was uploaded but not used, for example when sending failed. */
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  deleteFiles([id]);
  return new NextResponse(null, { status: 204 });
}
