import { NextResponse } from "next/server";
import { parseFutureSchedule } from "@/lib/schedule-time";
import { scheduler } from "@/lib/scheduler";

export const runtime = "nodejs";

/** Changes the message or time of a schedule that has not started. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const body = (await request.json()) as { message?: unknown; scheduledAt?: unknown };
    if (body.message !== undefined && typeof body.message !== "string") throw new Error("Invalid message.");
    const changes = {
      ...(typeof body.message === "string" ? { message: body.message.trim() } : {}),
      ...(body.scheduledAt !== undefined ? { scheduledAt: parseFutureSchedule(body.scheduledAt) } : {}),
    };
    return NextResponse.json(scheduler.update(id, changes));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to change the schedule." },
      { status: 409 },
    );
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!scheduler.cancel(id)) {
    return NextResponse.json(
      { error: "Schedule was not found or has already started." },
      { status: 409 },
    );
  }
  return new NextResponse(null, { status: 204 });
}
