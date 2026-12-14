import { describe, expect, it } from "vitest";
import { estimateCampaignMs, formatDuration } from "./estimate";

describe("estimateCampaignMs", () => {
  it("is zero for no recipients and only sending time for one", () => {
    expect(estimateCampaignMs(0, 15, 10, 120)).toBe(0);
    expect(estimateCampaignMs(1, 15, 10, 120)).toBe(2_000);
  });

  it("adds average gaps and batch rests", () => {
    // 21 recipients: 20 gaps, 2 of them batch rests.
    const expected = (18 * 15 * 1.25 + 2 * 120 * 1.5 + 21 * 2) * 1000;
    expect(estimateCampaignMs(21, 15, 10, 120)).toBe(expected);
  });
});

describe("formatDuration", () => {
  it("rounds to minutes and hours", () => {
    expect(formatDuration(20_000)).toBe("about 1 min");
    expect(formatDuration(37 * 60_000)).toBe("about 37 min");
    expect(formatDuration(130 * 60_000)).toBe("about 2 h 10 min");
    expect(formatDuration(120 * 60_000)).toBe("about 2 h");
  });
});
