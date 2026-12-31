import { describe, expect, it } from "vitest";
import { parseImageAttachment } from "./image-attachment";
import { MAX_IMAGE_BYTES } from "./image-limits";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString("base64");
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBPVP8 ")]).toString("base64");

describe("parseImageAttachment", () => {
  it("returns undefined when no image is sent", () => {
    expect(parseImageAttachment(undefined)).toBeUndefined();
    expect(parseImageAttachment(null)).toBeUndefined();
  });

  it("accepts JPG, PNG and WebP images", () => {
    expect(parseImageAttachment({ data: jpeg, mimetype: "image/jpeg", filename: "a.jpg" })?.mimetype).toBe("image/jpeg");
    expect(parseImageAttachment({ data: png, mimetype: "image/png", filename: "a.png" })?.data).toBe(png);
    expect(parseImageAttachment({ data: webp, mimetype: "image/webp", filename: "a.webp" })?.filename).toBe("a.webp");
  });

  it("refuses other file types", () => {
    expect(() => parseImageAttachment({ data: png, mimetype: "image/gif", filename: "a.gif" })).toThrow(/JPG, PNG and WebP/);
    expect(() => parseImageAttachment({ data: png, mimetype: "application/pdf", filename: "a.pdf" })).toThrow();
  });

  it("refuses a file whose contents do not match its type", () => {
    const text = Buffer.from("not really an image").toString("base64");
    expect(() => parseImageAttachment({ data: text, mimetype: "image/png", filename: "a.png" })).toThrow(/not a valid image/);
    expect(() => parseImageAttachment({ data: png, mimetype: "image/jpeg", filename: "a.jpg" })).toThrow(/not a valid image/);
  });

  it("refuses images over the size limit", () => {
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(MAX_IMAGE_BYTES)]).toString("base64");
    expect(() => parseImageAttachment({ data: big, mimetype: "image/jpeg", filename: "big.jpg" })).toThrow(/larger than/);
  });

  it("strips folders and odd characters from the file name", () => {
    expect(parseImageAttachment({ data: png, mimetype: "image/png", filename: "../../etc/<x>.png" })?.filename).toBe("x.png");
    expect(parseImageAttachment({ data: png, mimetype: "image/png" })?.filename).toBe("image.png");
  });
});
