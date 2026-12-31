import { normalizePhoneNumber } from "./phone";
import type { SendCampaign } from "./types";

/** Changes allowed to a campaign while some of its messages have not been sent. */
export type CampaignEdit =
  | { action: "message"; message: string }
  | { action: "recipient"; index: number; phone: string; name?: string }
  | { action: "remove"; index: number }
  | { action: "cancel" };

export function parseCampaignEdit(value: unknown): CampaignEdit {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid change.");
  const body = value as Record<string, unknown>;

  switch (body.action) {
    case "message":
      if (typeof body.message !== "string") throw new Error("Enter the message.");
      return { action: "message", message: body.message.trim() };
    case "recipient":
      if (typeof body.phone !== "string") throw new Error("Enter the phone number.");
      if (body.name !== undefined && typeof body.name !== "string") throw new Error("Invalid name.");
      return {
        action: "recipient",
        index: parseIndex(body.index),
        phone: body.phone,
        ...(typeof body.name === "string" ? { name: body.name } : {}),
      };
    case "remove":
      return { action: "remove", index: parseIndex(body.index) };
    case "cancel":
      return { action: "cancel" };
    default:
      throw new Error("Unknown change.");
  }
}

function parseIndex(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new Error("Invalid recipient.");
  return value;
}

/**
 * Applies an edit in place. Only messages still PENDING can change: one that is
 * sending or already sent is left alone, so nobody gets a different or second message.
 */
export function applyCampaignEdit(campaign: SendCampaign, edit: CampaignEdit, hasAttachment: boolean): void {
  if (campaign.status === "COMPLETED") throw new Error("This campaign has finished; nothing is left to change.");
  const pending = campaign.results.filter((result) => result.status === "PENDING");

  switch (edit.action) {
    case "message": {
      if (pending.length === 0) throw new Error("Every message has already gone out.");
      if (!edit.message && !hasAttachment) throw new Error("The message cannot be empty.");
      campaign.message = edit.message;
      return;
    }
    case "recipient": {
      const result = pendingResult(campaign, edit.index);
      const phone = normalizePhoneNumber(edit.phone);
      const duplicate = campaign.results.some(
        (other, index) => index !== edit.index && other.phone === phone && other.status !== "SKIPPED",
      );
      if (duplicate) throw new Error("This number is already in the campaign.");
      result.phone = phone;
      const name = edit.name?.trim();
      if (name) result.name = name;
      else delete result.name;
      return;
    }
    case "remove": {
      const result = pendingResult(campaign, edit.index);
      result.status = "SKIPPED";
      delete result.error;
      return;
    }
    case "cancel": {
      if (pending.length === 0) throw new Error("Every message has already gone out.");
      for (const result of pending) {
        result.status = "SKIPPED";
        delete result.error;
      }
      return;
    }
  }
}

function pendingResult(campaign: SendCampaign, index: number) {
  const result = campaign.results[index];
  if (!result) throw new Error("Recipient not found.");
  if (result.status !== "PENDING") {
    throw new Error("This message is already sending or sent, so it can no longer be changed.");
  }
  return result;
}
