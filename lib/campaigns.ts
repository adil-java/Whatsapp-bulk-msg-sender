import "server-only";

import { applyCampaignEdit, type CampaignEdit } from "@/lib/campaign-edits";
import type { Attachment } from "@/lib/attachment-limits";
import type { Recipient, SendCampaign } from "@/lib/types";
import { getMessageDelayMs } from "@/lib/config";
import { personalizeMessage } from "@/lib/message-template";
import { DailyLimitError, SkippedSend } from "@/lib/send-pacer";
import { sendPacer } from "@/lib/send-queue";
import { whatsapp } from "@/lib/whatsapp";

/** Campaigns run one after another; this is the end of that line. */
type CampaignQueue = { tail: Promise<void> };

/** How many finished campaigns the page keeps showing. */
const FINISHED_CAMPAIGNS_KEPT = 20;

class CampaignService {
  constructor(
    private readonly campaigns: Map<string, SendCampaign>,
    // Kept apart from the campaign, so status checks do not copy the attachment each time.
    private readonly attachments: Map<string, Attachment>,
    private readonly queue: CampaignQueue,
  ) {}

  start(recipients: Recipient[], message: string, delayMs: number, attachment?: Attachment): SendCampaign {
    const waiting = [...this.campaigns.values()].some((other) => other.status !== "COMPLETED");
    const campaign: SendCampaign = {
      id: crypto.randomUUID(),
      message,
      delayMs,
      ...(attachment ? { attachmentName: attachment.filename } : {}),
      createdAt: new Date().toISOString(),
      // Starts once every campaign added before it has finished.
      status: waiting ? "QUEUED" : "PROCESSING",
      results: recipients.map(({ phone, name }) => ({ phone, ...(name ? { name } : {}), status: "PENDING" })),
    };

    this.campaigns.set(campaign.id, campaign);
    if (attachment) this.attachments.set(campaign.id, attachment);
    this.queue.tail = this.queue.tail.then(() => this.process(campaign)).catch(() => undefined);
    this.prune();
    return structuredClone(campaign);
  }

  get(id: string): SendCampaign | null {
    const campaign = this.campaigns.get(id);
    return campaign ? structuredClone(campaign) : null;
  }

  /** Newest first. */
  list(): SendCampaign[] {
    return [...this.campaigns.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((campaign) => structuredClone(campaign));
  }

  /** Changes messages that have not been sent yet; see applyCampaignEdit. */
  edit(id: string, edit: CampaignEdit): SendCampaign {
    const campaign = this.campaigns.get(id);
    if (!campaign) throw new Error("Campaign not found.");
    applyCampaignEdit(campaign, edit, this.attachments.has(id));
    return structuredClone(campaign);
  }

  /** Forgets the oldest finished campaigns, so memory does not grow without end. */
  private prune(): void {
    const finished = [...this.campaigns.values()]
      .filter((campaign) => campaign.status === "COMPLETED")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const campaign of finished.slice(FINISHED_CAMPAIGNS_KEPT)) this.campaigns.delete(campaign.id);
  }

  private async process(campaign: SendCampaign): Promise<void> {
    campaign.status = "PROCESSING";
    campaign.startedAt = new Date().toISOString();
    try {
      await this.sendAll(campaign);
    } finally {
      // Always finish, so the next queued campaign can start.
      delete campaign.nextSendAt;
      this.attachments.delete(campaign.id);
      campaign.status = "COMPLETED";
      campaign.completedAt = new Date().toISOString();
    }
  }

  private async sendAll(campaign: SendCampaign): Promise<void> {
    const delayMs = campaign.delayMs || getMessageDelayMs();
    const attachment = this.attachments.get(campaign.id);

    for (let index = 0; index < campaign.results.length; index += 1) {
      const result = campaign.results[index];
      // Removed (or cancelled) before its turn.
      if (result.status !== "PENDING") continue;

      try {
        await sendPacer.run(
          delayMs,
          async () => {
            delete campaign.nextSendAt;
            // It may have been removed while waiting for the gap to pass.
            if (result.status !== "PENDING") throw new SkippedSend();
            result.status = "SENDING";
            await whatsapp.sendMessage(
              result.phone,
              personalizeMessage(campaign.message, result.name),
              attachment,
            );
          },
          (startsAt) => {
            campaign.nextSendAt = startsAt.toISOString();
          },
        );
        result.status = "SENT";
      } catch (error) {
        if (error instanceof SkippedSend) continue;
        result.status = "FAILED";
        result.error = error instanceof Error ? error.message : String(error);

        if (error instanceof DailyLimitError) {
          // Stop here: everything left would hit the same limit.
          for (const remaining of campaign.results.slice(index + 1)) {
            if (remaining.status !== "PENDING") continue;
            remaining.status = "FAILED";
            remaining.error = error.message;
          }
          break;
        }
      }
    }
  }
}

const globalForCampaigns = globalThis as typeof globalThis & {
  campaignStore?: Map<string, SendCampaign>;
  campaignAttachments?: Map<string, Attachment>;
  campaignQueue?: CampaignQueue;
};

const campaignStore =
  globalForCampaigns.campaignStore ?? (globalForCampaigns.campaignStore = new Map<string, SendCampaign>());

// Recreate the service wrapper after a dev hot reload so it always references
// the current WhatsApp module, while keeping campaign results in shared state.
export const campaigns = new CampaignService(
  campaignStore,
  globalForCampaigns.campaignAttachments ?? (globalForCampaigns.campaignAttachments = new Map<string, Attachment>()),
  globalForCampaigns.campaignQueue ?? (globalForCampaigns.campaignQueue = { tail: Promise.resolve() }),
);
