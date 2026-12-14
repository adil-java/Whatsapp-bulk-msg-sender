// Shared by the form and the server.

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type ImageAttachment = {
  /** File contents, base64-encoded. */
  data: string;
  mimetype: (typeof ALLOWED_IMAGE_TYPES)[number];
  filename: string;
};
