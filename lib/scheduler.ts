import "server-only";

import { campaigns } from "@/lib/campaigns";
import { getMessageDelayMs } from "@/lib/config";
import type { ImageAttachment } from "@/lib/image-limits";
import type { Recipient, ScheduledCampaign } from "@/lib/types";

class Scheduler {
  private static readonly MAX_TIMEOUT_MS = 2_147_483_647;
  private schedules = new Map<string, ScheduledCampaign>();
  private timers = new Map<string, NodeJS.Timeout>();
  // Kept apart from the entries, so listing schedules does not copy images.
  private images = new Map<string, ImageAttachment>();

  schedule(
    recipients: Recipient[],
    message: string,
    scheduledAt: Date,
    delayMs: number,
    image?: ImageAttachment,
  ): ScheduledCampaign {
    const entry: ScheduledCampaign = {
      id: crypto.randomUUID(),
      recipients,
      message,
      delayMs,
      ...(image ? { imageName: image.filename } : {}),
      scheduledAt: scheduledAt.toISOString(),
      createdAt: new Date().toISOString(),
      status: "SCHEDULED",
    };

    this.schedules.set(entry.id, entry);
    if (image) this.images.set(entry.id, image);
    this.arm(entry.id);
    return structuredClone(entry);
  }

  private arm(id: string): void {
    const entry = this.schedules.get(id);
    if (!entry || entry.status !== "SCHEDULED") return;
    const remaining = new Date(entry.scheduledAt).getTime() - Date.now();
    const delay = Math.min(Math.max(remaining, 0), Scheduler.MAX_TIMEOUT_MS);
    const timer = setTimeout(() => {
      if (new Date(entry.scheduledAt).getTime() > Date.now()) this.arm(id);
      else this.execute(id);
    }, delay);
    this.timers.set(id, timer);
  }

  list(): ScheduledCampaign[] {
    for (const entry of this.schedules.values()) this.syncCampaign(entry);
    return [...this.schedules.values()]
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
      .map((entry) => structuredClone(entry));
  }

  /** Changes the message or time of a schedule that has not started yet. */
  update(id: string, changes: { message?: string; scheduledAt?: Date }): ScheduledCampaign {
    const entry = this.schedules.get(id);
    if (!entry) throw new Error("Schedule not found.");
    if (entry.status !== "SCHEDULED") {
      throw new Error("This schedule has already started. Edit its messages in the campaign list instead.");
    }
    if (changes.message !== undefined) {
      if (!changes.message && !this.images.has(id)) throw new Error("The message cannot be empty.");
      entry.message = changes.message;
    }
    if (changes.scheduledAt) {
      entry.scheduledAt = changes.scheduledAt.toISOString();
      const timer = this.timers.get(id);
      if (timer) clearTimeout(timer);
      this.timers.delete(id);
      this.arm(id);
    }
    return structuredClone(entry);
  }

  cancel(id: string): boolean {
    const entry = this.schedules.get(id);
    if (!entry || entry.status !== "SCHEDULED") return false;

    const timer = this.timers.get(id);
    if (timer) clearTimeout(timer);
    this.timers.delete(id);
    this.schedules.delete(id);
    this.images.delete(id);
    return true;
  }

  private execute(id: string): void {
    const entry = this.schedules.get(id);
    if (!entry || entry.status !== "SCHEDULED") return;

    this.timers.delete(id);
    entry.status = "PROCESSING";
    const campaign = campaigns.start(
      entry.recipients,
      entry.message,
      entry.delayMs || getMessageDelayMs(),
      this.images.get(id),
    );
    // The campaign now holds the image.
    this.images.delete(id);
    entry.campaignId = campaign.id;
    entry.results = campaign.results;
  }

  private syncCampaign(entry: ScheduledCampaign): void {
    if (!entry.campaignId) return;
    const campaign = campaigns.get(entry.campaignId);
    if (!campaign) return;
    entry.results = campaign.results;
    // QUEUED while an earlier campaign is still sending.
    entry.status = campaign.status;
  }
}

const globalForScheduler = globalThis as typeof globalThis & { scheduler?: Scheduler };

export const scheduler = globalForScheduler.scheduler ?? (globalForScheduler.scheduler = new Scheduler());
