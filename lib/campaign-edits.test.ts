import { describe, expect, it } from "vitest";
import { applyCampaignEdit, parseCampaignEdit } from "./campaign-edits";
import type { SendCampaign } from "./types";

function campaign(): SendCampaign {
  return {
    id: "c1",
    message: "Hello {recipient name}",
    delayMs: 15_000,
    createdAt: new Date(0).toISOString(),
    status: "PROCESSING",
    results: [
      { phone: "923001111111", name: "Sent", status: "SENT" },
      { phone: "923002222222", name: "Sending", status: "SENDING" },
      { phone: "923003333333", name: "Ali", status: "PENDING" },
      { phone: "923004444444", status: "PENDING" },
    ],
  };
}

describe("applyCampaignEdit", () => {
  it("changes the message for everyone not yet sent", () => {
    const c = campaign();
    applyCampaignEdit(c, { action: "message", message: "New text" }, false);
    expect(c.message).toBe("New text");
  });

  it("refuses an empty message unless an image is attached", () => {
    expect(() => applyCampaignEdit(campaign(), { action: "message", message: "" }, false)).toThrow("empty");
    const c = campaign();
    applyCampaignEdit(c, { action: "message", message: "" }, true);
    expect(c.message).toBe("");
  });

  it("edits a pending recipient's number and name", () => {
    const c = campaign();
    applyCampaignEdit(c, { action: "recipient", index: 2, phone: "+92 300 5555555", name: " Sara " }, false);
    expect(c.results[2]).toEqual({ phone: "923005555555", name: "Sara", status: "PENDING" });
  });

  it("does not touch a message that is sending or sent", () => {
    const c = campaign();
    expect(() => applyCampaignEdit(c, { action: "recipient", index: 1, phone: "923005555555" }, false)).toThrow(
      "already sending or sent",
    );
    expect(() => applyCampaignEdit(c, { action: "remove", index: 0 }, false)).toThrow("already sending or sent");
  });

  it("refuses a number already in the campaign", () => {
    expect(() =>
      applyCampaignEdit(campaign(), { action: "recipient", index: 3, phone: "923003333333" }, false),
    ).toThrow("already in the campaign");
  });

  it("removes one pending recipient, or cancels all of them", () => {
    const c = campaign();
    applyCampaignEdit(c, { action: "remove", index: 2 }, false);
    expect(c.results.map((r) => r.status)).toEqual(["SENT", "SENDING", "SKIPPED", "PENDING"]);
    applyCampaignEdit(c, { action: "cancel" }, false);
    expect(c.results.map((r) => r.status)).toEqual(["SENT", "SENDING", "SKIPPED", "SKIPPED"]);
  });

  it("refuses changes to a finished campaign", () => {
    const c = { ...campaign(), status: "COMPLETED" as const };
    expect(() => applyCampaignEdit(c, { action: "cancel" }, false)).toThrow("finished");
  });
});

describe("parseCampaignEdit", () => {
  it("accepts known changes and rejects others", () => {
    expect(parseCampaignEdit({ action: "remove", index: 1 })).toEqual({ action: "remove", index: 1 });
    expect(() => parseCampaignEdit({ action: "remove", index: -1 })).toThrow();
    expect(() => parseCampaignEdit({ action: "explode" })).toThrow("Unknown");
  });
});
