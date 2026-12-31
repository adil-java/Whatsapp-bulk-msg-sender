import { describe, expect, it, vi } from "vitest";
import { DailyLimitError, SendPacer, SkippedSend, type PacerLimits } from "./send-pacer";

function setup(limits: Partial<PacerLimits> = {}, random = () => 0.5) {
  let clock = 1_000_000;
  const waits: number[] = [];
  const sends: number[] = [];
  const pacer = new SendPacer({
    limits: () => ({ batchSize: 100, batchPauseMs: 120_000, dailyLimit: 1000, ...limits }),
    now: () => clock,
    random,
    sleep: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
  });
  const send = (delayMs = 10_000, fail = false) =>
    pacer.run(delayMs, async () => {
      sends.push(clock);
      clock += 1_000; // time WhatsApp takes to send
      if (fail) throw new Error("failed");
    });
  return { pacer, waits, sends, send, advance: (ms: number) => (clock += ms) };
}

describe("SendPacer", () => {
  it("sends the first message at once and randomizes later gaps above the minimum", async () => {
    const randoms = [0, 1, 0.5];
    const { waits, send } = setup({}, () => randoms.shift() ?? 0);
    await send();
    await send();
    await send();
    await send();
    // Gap = 10s × (1 + 0.5 × random), counted from when the previous send finished.
    expect(waits).toEqual([10_000, 15_000, 12_500]);
  });

  it("never lets two campaigns send at the same time", async () => {
    const { sends, send } = setup({}, () => 0);
    await Promise.all([send(), send(), send(), send()]);
    for (let i = 1; i < sends.length; i += 1) {
      // 1s sending + at least 10s of silence.
      expect(sends[i] - sends[i - 1]).toBeGreaterThanOrEqual(11_000);
    }
  });

  it("keeps the gap after a failed send", async () => {
    const { waits, send } = setup({}, () => 0);
    await expect(send(10_000, true)).rejects.toThrow("failed");
    await send();
    expect(waits).toEqual([10_000]);
  });

  it("does not count a skipped send or add a gap for it", async () => {
    const { pacer, waits, send } = setup({}, () => 0);
    await send();
    await expect(
      pacer.run(10_000, async () => {
        throw new SkippedSend();
      }),
    ).rejects.toBeInstanceOf(SkippedSend);
    await send();
    // The skipped turn already waited the gap, so the next send goes straight away.
    expect(waits).toEqual([10_000]);
    expect(pacer.sentInLastDay()).toBe(2);
  });

  it("rests longer after each batch", async () => {
    const { waits, send } = setup({ batchSize: 2 }, () => 0);
    for (let i = 0; i < 5; i += 1) await send();
    expect(waits).toEqual([10_000, 120_000, 10_000, 120_000]);
  });

  it("treats a long idle period as the rest", async () => {
    const { waits, send, advance } = setup({ batchSize: 2 }, () => 0);
    await send();
    await send();
    advance(200_000);
    await send();
    expect(waits).toEqual([10_000]);
  });

  it("stops at the daily limit and allows sending again 24 hours later", async () => {
    const { pacer, send, advance } = setup({ dailyLimit: 2 }, () => 0);
    await send();
    await send();
    await expect(send()).rejects.toBeInstanceOf(DailyLimitError);
    expect(pacer.sentInLastDay()).toBe(2);
    advance(24 * 60 * 60 * 1000);
    await expect(send()).resolves.toBeUndefined();
  });

  it("does not count failed sends toward the daily limit", async () => {
    const { send } = setup({ dailyLimit: 1 }, () => 0);
    await expect(send(10_000, true)).rejects.toThrow("failed");
    await expect(send()).resolves.toBeUndefined();
  });
});

describe("contacts with several files", () => {
  it("counts every file towards the daily limit", async () => {
    const pacer = new SendPacer({ limits: () => ({ batchSize: 100, batchPauseMs: 1000, dailyLimit: 5 }), sleep: async () => undefined });
    await pacer.run(0, async () => undefined, undefined, 3);
    expect(pacer.sentInLastDay()).toBe(3);
  });

  it("refuses a contact whose files do not all fit in today's limit", async () => {
    const pacer = new SendPacer({ limits: () => ({ batchSize: 100, batchPauseMs: 1000, dailyLimit: 5 }), sleep: async () => undefined });
    await pacer.run(0, async () => undefined, undefined, 3);
    const task = vi.fn(async () => undefined);
    await expect(pacer.run(0, task, undefined, 3)).rejects.toThrow(/needs 3 messages \(one per file\)/);
    expect(task).not.toHaveBeenCalled();
    expect(pacer.sentInLastDay()).toBe(3);
    await pacer.run(0, async () => undefined, undefined, 2);
    expect(pacer.sentInLastDay()).toBe(5);
  });
});
