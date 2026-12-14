import { describe, expect, it } from "vitest";
import { normalizePairingPhone } from "./pairing-phone";

describe("normalizePairingPhone", () => {
  it("accepts international numbers in common formats", () => {
    expect(normalizePairingPhone("923001234567")).toBe("923001234567");
    expect(normalizePairingPhone("+92 300 1234567")).toBe("923001234567");
    expect(normalizePairingPhone("+92-300-123-4567")).toBe("923001234567");
    expect(normalizePairingPhone("0092 (300) 1234567")).toBe("923001234567");
  });

  it("asks for the country code on local numbers", () => {
    expect(() => normalizePairingPhone("03001234567")).toThrow(/country code/);
  });

  it("refuses empty, non-numeric and wrong-length values", () => {
    expect(() => normalizePairingPhone("")).toThrow(/Enter the phone number/);
    expect(() => normalizePairingPhone(undefined)).toThrow(/Enter the phone number/);
    expect(() => normalizePairingPhone("92300abc4567")).toThrow(/only digits/);
    expect(() => normalizePairingPhone("+1234")).toThrow(/8 to 15 digits/);
    expect(() => normalizePairingPhone("+1234567890123456")).toThrow(/8 to 15 digits/);
  });
});
