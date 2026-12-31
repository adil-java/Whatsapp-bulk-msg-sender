// Shared by the form and the server.

/** How WhatsApp shows the file: as a photo, a playable video, or a document to download. */
export type AttachmentKind = "image" | "video" | "document";

type FileType = { mimetype: string; kind: AttachmentKind; label: string };

/**
 * The files a campaign can send, by extension. The extension decides the type,
 * because browsers report some (such as .csv on Windows) under other types.
 * Audio goes as a document, since WhatsApp voice messages cannot have a caption.
 */
export const FILE_TYPES: Record<string, FileType> = {
  jpg: { mimetype: "image/jpeg", kind: "image", label: "JPG" },
  jpeg: { mimetype: "image/jpeg", kind: "image", label: "JPG" },
  png: { mimetype: "image/png", kind: "image", label: "PNG" },
  webp: { mimetype: "image/webp", kind: "image", label: "WebP" },
  mp4: { mimetype: "video/mp4", kind: "video", label: "MP4" },
  pdf: { mimetype: "application/pdf", kind: "document", label: "PDF" },
  doc: { mimetype: "application/msword", kind: "document", label: "Word" },
  docx: {
    mimetype: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    kind: "document",
    label: "Word",
  },
  xls: { mimetype: "application/vnd.ms-excel", kind: "document", label: "Excel" },
  xlsx: { mimetype: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", kind: "document", label: "Excel" },
  ppt: { mimetype: "application/vnd.ms-powerpoint", kind: "document", label: "PowerPoint" },
  pptx: {
    mimetype: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    kind: "document",
    label: "PowerPoint",
  },
  txt: { mimetype: "text/plain", kind: "document", label: "Text" },
  csv: { mimetype: "text/csv", kind: "document", label: "CSV" },
  zip: { mimetype: "application/zip", kind: "document", label: "ZIP" },
  mp3: { mimetype: "audio/mpeg", kind: "document", label: "MP3" },
  m4a: { mimetype: "audio/mp4", kind: "document", label: "M4A" },
  ogg: { mimetype: "audio/ogg", kind: "document", label: "OGG" },
};

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** Files every contact gets; each is its own WhatsApp message. */
export const MAX_SHARED_FILES = 5;
/** WhatsApp's own limit for videos; also used for documents, which are held in memory per campaign. */
export const MAX_FILE_BYTES = 16 * 1024 * 1024;

export function maxBytesFor(kind: AttachmentKind): number {
  return kind === "image" ? MAX_IMAGE_BYTES : MAX_FILE_BYTES;
}

/** The lower-case extension of a file name, without the dot. */
export function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot === -1 ? "" : filename.slice(dot + 1).toLowerCase();
}

export function fileTypeOf(filename: string): FileType | undefined {
  return Object.hasOwn(FILE_TYPES, extensionOf(filename)) ? FILE_TYPES[extensionOf(filename)] : undefined;
}

/** For the file picker. */
export const ACCEPTED_EXTENSIONS = Object.keys(FILE_TYPES).map((extension) => `.${extension}`).join(",");

export const ACCEPTED_SUMMARY = "images, PDF, Word, Excel, PowerPoint, text, CSV, ZIP, MP4 video or audio";

export type Attachment = {
  /** File contents, base64-encoded. */
  data: string;
  mimetype: string;
  filename: string;
  kind: AttachmentKind;
};

/** For lists: "a personal file for each contact · price.pdf, menu.jpg". */
export function describeCampaignFiles(campaign: { files?: string[]; personalFiles?: boolean }): string {
  const parts = [
    ...(campaign.personalFiles ? ["a personal file for each contact"] : []),
    ...(campaign.files?.length ? [campaign.files.join(", ")] : []),
  ];
  return parts.length > 0 ? `With ${parts.join(" + ")}` : "";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB`;
}
