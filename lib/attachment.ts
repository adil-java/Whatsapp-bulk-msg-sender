import { ALLOWED_IMAGE_TYPES, MAX_IMAGE_BYTES, type ImageAttachment } from "./image-limits";

/** Each allowed type's file signature, so a renamed non-image file is refused. */
function matchesSignature(bytes: Buffer, mimetype: ImageAttachment["mimetype"]): boolean {
  switch (mimetype) {
    case "image/jpeg":
      return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/png":
      return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case "image/webp":
      return bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
  }
}

function cleanFilename(value: unknown, mimetype: ImageAttachment["mimetype"]): string {
  const extension = mimetype === "image/jpeg" ? "jpg" : mimetype.slice("image/".length);
  const name = typeof value === "string" ? value.split(/[\\/]/).pop()?.replace(/[^\w.\- ]/g, "").trim() : "";
  return (name || `image.${extension}`).slice(0, 100);
}

/** Returns the checked image, undefined when none was sent, or throws when it is not acceptable. */
export function parseImageAttachment(value: unknown): ImageAttachment | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object") throw new Error("The image could not be read.");

  const { data, mimetype, filename } = value as Record<string, unknown>;
  if (!ALLOWED_IMAGE_TYPES.includes(mimetype as ImageAttachment["mimetype"])) {
    throw new Error("Only JPG, PNG and WebP images can be sent.");
  }
  const type = mimetype as ImageAttachment["mimetype"];
  if (typeof data !== "string" || !data) throw new Error("The image could not be read.");

  const bytes = Buffer.from(data, "base64");
  if (bytes.length === 0) throw new Error("The image could not be read.");
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new Error(`The image is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`);
  }
  if (!matchesSignature(bytes, type)) throw new Error("The file is not a valid image.");

  // Re-encode, so only the decoded bytes are kept.
  return { data: bytes.toString("base64"), mimetype: type, filename: cleanFilename(filename, type) };
}
