import { beforeEach, describe, expect, it, vi } from "vitest";
import { SendPacer } from "./send-pacer";

// A fake WhatsApp that records what it would send, and a pacer that does not wait.
const sent: string[] = [];
vi.mock("server-only", () => ({}));
vi.mock("@/lib/whatsapp", () => ({
  whatsapp: {
    sendMessage: async (phone: string, message: string) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      sent.push(`${phone}:${message}`);
    },
  },
}));
vi.mock("@/lib/send-queue", () => ({
  sendPacer: new SendPacer({
    limits: () => ({ batchSize: 100, batchPauseMs: 60_000, dailyLimit: 1000 }),
    sleep: async () => undefined,
  }),
}));

async function load() {
  const globals = globalThis as Record<string, unknown>;
  delete globals.campaignStore;
  delete globals.campaignAttachments;
  delete globals.campaignQueue;
  vi.resetModules();
  return (await import("./campaigns")).campaigns;
}

const done = async (campaigns: Awaited<ReturnType<typeof load>>, id: string) =>
  vi.waitFor(() => expect(campaigns.get(id)?.status).toBe("COMPLETED"));

describe("campaign queue", () => {
  beforeEach(() => {
    sent.length = 0;
  });

  it("runs a campaign added while another is sending after it, not alongside it", async () => {
    const campaigns = await load();
    const first = campaigns.start([{ phone: "923001111111" }, { phone: "923002222222" }], "first", 10_000);
    const second = campaigns.start([{ phone: "923003333333" }], "second", 10_000);
    expect(first.status).toBe("PROCESSING");
    expect(second.status).toBe("QUEUED");

    await done(campaigns, second.id);
    expect(sent).toEqual(["923001111111:first", "923002222222:first", "923003333333:second"]);
  });

  it("uses edits made while a campaign waits in the queue", async () => {
    const campaigns = await load();
    const first = campaigns.start([{ phone: "923001111111" }], "first", 10_000);
    const second = campaigns.start([{ phone: "923003333333" }, { phone: "923004444444" }], "old", 10_000);
    campaigns.edit(second.id, { action: "message", message: "new" });
    campaigns.edit(second.id, { action: "recipient", index: 0, phone: "923005555555", name: "Sara" });
    campaigns.edit(second.id, { action: "remove", index: 1 });

    await done(campaigns, second.id);
    expect(sent).toEqual(["923001111111:first", "923005555555:new"]);
    expect(campaigns.get(second.id)?.results.map((r) => r.status)).toEqual(["SENT", "SKIPPED"]);
    expect(campaigns.get(first.id)?.status).toBe("COMPLETED");
  });

  it("finishes a cancelled campaign without sending and moves on to the next", async () => {
    const campaigns = await load();
    const first = campaigns.start([{ phone: "923001111111" }], "first", 10_000);
    const cancelled = campaigns.start([{ phone: "923002222222" }], "cancelled", 10_000);
    const third = campaigns.start([{ phone: "923003333333" }], "third", 10_000);
    campaigns.edit(cancelled.id, { action: "cancel" });

    await done(campaigns, third.id);
    expect(sent).toEqual(["923001111111:first", "923003333333:third"]);
    expect(campaigns.get(first.id)?.status).toBe("COMPLETED");
  });
});
