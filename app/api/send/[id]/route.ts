import { NextResponse } from "next/server";
import { parseCampaignEdit } from "@/lib/campaign-edits";
import { campaigns } from "@/lib/campaigns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const campaign = campaigns.get(id);

  if (!campaign) {
    return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
  }

  return NextResponse.json(campaign);
}

/** Edits messages that have not been sent yet: the text, a recipient, or removes them. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const edit = parseCampaignEdit(await request.json());
    return NextResponse.json(campaigns.edit(id, edit));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to change the campaign." },
      { status: 409 },
    );
  }
}
