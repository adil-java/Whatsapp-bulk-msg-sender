import { extensionOf, fileTypeOf, formatBytes, maxBytesFor, type Attachment } from "./attachment-limits";

const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

function startsWith(bytes: Buffer, prefix: Buffer | string): boolean {
  const expected = typeof prefix === "string" ? Buffer.from(prefix, "latin1") : prefix;
  return bytes.length >= expected.length && bytes.subarray(0, expected.length).equals(expected);
}

/** Readable text: valid UTF-8 with no NUL bytes, so a renamed program is refused. */
function isText(bytes: Buffer): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Checks that the contents match the extension, so a renamed file of another kind is refused. */
function matchesContents(bytes: Buffer, extension: string): boolean {
  switch (extension) {
    case "jpg":
    case "jpeg":
      return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "png":
      return startsWith(bytes, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case "webp":
      return startsWith(bytes, "RIFF") && bytes.subarray(8, 12).toString("latin1") === "WEBP";
    case "mp4":
    case "m4a":
      return bytes.subarray(4, 8).toString("latin1") === "ftyp";
    case "pdf":
      return startsWith(bytes, "%PDF-");
    case "docx":
    case "xlsx":
    case "pptx":
    case "zip":
      return startsWith(bytes, ZIP);
    case "doc":
    case "xls":
    case "ppt":
      return startsWith(bytes, OLE);
    case "txt":
    case "csv":
      return isText(bytes);
    case "mp3":
      // An ID3 tag, or straight into an MPEG audio frame.
      return startsWith(bytes, "ID3") || (bytes.length > 1 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
    case "ogg":
      return startsWith(bytes, "OggS");
    default:
      return false;
  }
}

function cleanFilename(value: string): string {
  const name = value.split(/[\\/]/).pop()?.replace(/[^\w.\- ()]/g, "").trim() ?? "";
  // Keep the extension when shortening a long name.
  if (name.length <= 100) return name;
  const extension = extensionOf(name);
  return `${name.slice(0, 99 - extension.length)}.${extension}`;
}

/** Returns the checked file, undefined when none was sent, or throws when it is not acceptable. */
export function parseAttachment(value: unknown): Attachment | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object") throw new Error("The file could not be read.");

  const { data, filename } = value as Record<string, unknown>;
  const name = typeof filename === "string" ? cleanFilename(filename) : "";
  const type = fileTypeOf(name);
  // Every message names the file, so with many personal files it is clear which one.
  const label = name ? `"${name}"` : "The file";
  if (!type) {
    throw new Error(
      `${label} cannot be sent: this kind of file is not supported. Choose an image, PDF, Word, Excel, PowerPoint, text, CSV, ZIP, MP4 or audio file.`,
    );
  }
  if (typeof data !== "string" || !data) throw new Error(`${label} could not be read. Choose it again.`);

  const bytes = Buffer.from(data, "base64");
  if (bytes.length === 0) throw new Error(`${label} is empty.`);
  const limit = maxBytesFor(type.kind);
  if (bytes.length > limit) {
    throw new Error(`${label} is ${formatBytes(bytes.length)}, larger than the ${formatBytes(limit)} limit for ${type.kind === "image" ? "images" : "this kind of file"}.`);
  }
  if (!matchesContents(bytes, extensionOf(name))) {
    throw new Error(
      `${label} is not a valid ${type.label} file. It may be damaged, or another kind of file renamed to .${extensionOf(name)}.`,
    );
  }

  // Re-encode, so only the decoded bytes are kept.
  return { data: bytes.toString("base64"), mimetype: type.mimetype, filename: name, kind: type.kind };
}
