import { describe, expect, it } from "vitest";
import { parseAttachment } from "./attachment";
import { MAX_FILE_BYTES, MAX_IMAGE_BYTES, fileTypeOf, formatBytes } from "./attachment-limits";

const b64 = (...parts: Array<string | number[]>) =>
  Buffer.concat(parts.map((part) => (typeof part === "string" ? Buffer.from(part, "latin1") : Buffer.from(part)))).toString(
    "base64",
  );

const png = b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const jpeg = b64([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const webp = b64("RIFF", [0, 0, 0, 0], "WEBPVP8 ");
const pdf = b64("%PDF-1.7\n...");
const zip = b64([0x50, 0x4b, 0x03, 0x04, 20, 0]);
const ole = b64([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]);
const mp4 = b64([0, 0, 0, 0x20], "ftypisom");
const mp3 = b64("ID3", [4, 0, 0]);
const ogg = b64("OggS", [0]);
const csv = b64("name,phone\nAyesha,+923001234567\n");
const exe = b64("MZ", [0x90, 0, 3, 0]);

const parse = (filename: string, data: string) => {
  const attachment = parseAttachment({ data, filename });
  if (!attachment) throw new Error("expected a file");
  return attachment;
};

describe("parseAttachment", () => {
  it("returns undefined when no file is sent", () => {
    expect(parseAttachment(undefined)).toBeUndefined();
    expect(parseAttachment(null)).toBeUndefined();
  });

  it("sends images as photos", () => {
    expect(parse("a.jpg", jpeg)).toMatchObject({ kind: "image", mimetype: "image/jpeg" });
    expect(parse("A.JPEG", jpeg)).toMatchObject({ kind: "image", mimetype: "image/jpeg" });
    expect(parse("a.png", png)).toMatchObject({ kind: "image", data: png });
    expect(parse("a.webp", webp)).toMatchObject({ kind: "image", filename: "a.webp" });
  });

  it("sends MP4 as a video", () => {
    expect(parse("clip.mp4", mp4)).toMatchObject({ kind: "video", mimetype: "video/mp4" });
  });

  it("sends PDF, Office, text, ZIP and audio files as documents", () => {
    expect(parse("price list.pdf", pdf)).toMatchObject({ kind: "document", mimetype: "application/pdf" });
    for (const name of ["a.docx", "a.xlsx", "a.pptx", "a.zip"]) expect(parse(name, zip).kind).toBe("document");
    for (const name of ["a.doc", "a.xls", "a.ppt"]) expect(parse(name, ole).kind).toBe("document");
    expect(parse("list.csv", csv)).toMatchObject({ kind: "document", mimetype: "text/csv" });
    expect(parse("notes.txt", b64("Hello, سلام 👋")).kind).toBe("document");
    expect(parse("song.mp3", mp3)).toMatchObject({ kind: "document", mimetype: "audio/mpeg" });
    expect(parse("voice.ogg", ogg).kind).toBe("document");
    expect(parse("voice.m4a", mp4).kind).toBe("document");
  });

  it("refuses kinds of file it does not send", () => {
    expect(() => parse("setup.exe", exe)).toThrow(/cannot be sent/);
    expect(() => parse("noextension", pdf)).toThrow(/cannot be sent/);
    expect(() => parse("a.gif", png)).toThrow(/cannot be sent/);
  });

  it("refuses a file whose contents do not match its extension", () => {
    expect(() => parse("invoice.pdf", exe)).toThrow(/"invoice.pdf" is not a valid PDF file. It may be damaged, or another kind of file renamed to .pdf/);
    expect(() => parse("a.png", jpeg)).toThrow(/not a valid PNG/);
    expect(() => parse("a.docx", pdf)).toThrow(/not a valid Word/);
    expect(() => parse("a.txt", exe)).toThrow(/not a valid Text/);
    expect(() => parse("a.mp4", pdf)).toThrow(/not a valid MP4/);
  });

  it("refuses empty and unreadable files", () => {
    expect(() => parse("a.pdf", "")).toThrow(/could not be read/);
    expect(() => parseAttachment("a.pdf")).toThrow(/could not be read/);
  });

  it("allows 5 MB for images and 16 MB for other files", () => {
    const image = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(MAX_IMAGE_BYTES)]).toString("base64");
    expect(() => parse("big.jpg", image)).toThrow(/"big.jpg" is 5 MB, larger than the 5 MB limit for images/);

    const sixMb = Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(6 * 1024 * 1024)]).toString("base64");
    expect(parse("big.pdf", sixMb).kind).toBe("document");
    const tooBig = Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(MAX_FILE_BYTES)]).toString("base64");
    expect(() => parse("huge.pdf", tooBig)).toThrow(/"huge.pdf" is 16 MB, larger than the 16 MB limit/);
  });

  it("strips folders and odd characters from the file name, keeping the extension", () => {
    expect(parse("../../etc/<x>.png", png).filename).toBe("x.png");
    expect(parse("C:\\Users\\me\\Report (final).pdf", pdf).filename).toBe("Report (final).pdf");
    const long = parse(`${"a".repeat(150)}.pdf`, pdf).filename;
    expect(long).toHaveLength(100);
    expect(long.endsWith(".pdf")).toBe(true);
  });
});

describe("attachment helpers", () => {
  it("recognises extensions in any case, and nothing inherited", () => {
    expect(fileTypeOf("A.PDF")?.label).toBe("PDF");
    expect(fileTypeOf("x.constructor")).toBeUndefined();
    expect(fileTypeOf("x.toString")).toBeUndefined();
  });

  it("formats sizes for people", () => {
    expect(formatBytes(300)).toBe("1 KB");
    expect(formatBytes(250 * 1024)).toBe("250 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5 MB");
    expect(formatBytes(1.5 * 1024 * 1024)).toBe("1.5 MB");
  });
});
