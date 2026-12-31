import "server-only";

import { MAX_SHARED_FILES } from "@/lib/attachment-limits";
import { fileInfo, type StoredFile } from "@/lib/file-store";
import type { Recipient } from "@/lib/types";

export type CampaignFiles = {
  /** Sent to every contact. */
  shared: StoredFile[];
  /** The contacts, each with the name of their own file if they have one. */
  recipients: Array<Recipient & { fileName?: string }>;
};

/** Checks the uploaded files a new campaign refers to. */
export function resolveCampaignFiles(files: unknown, recipients: Recipient[]): CampaignFiles {
  if (files !== undefined && !Array.isArray(files)) throw new Error("The campaign's files could not be read. Choose them again.");
  const ids = (files ?? []) as unknown[];
  if (ids.length > MAX_SHARED_FILES) throw new Error(`A campaign can send at most ${MAX_SHARED_FILES} files to everyone. Remove some and try again.`);
  if (new Set(ids).size !== ids.length) throw new Error("The same file was added twice under Files for everyone. Remove one copy.");
  const shared = ids.map((id) => fileInfo(id));

  const personal = new Set<string>();
  const withFiles = recipients.map((recipient) => {
    if (!recipient.fileId) return recipient;
    // One person's file must never reach someone else.
    if (personal.has(recipient.fileId)) throw new Error(
        `${recipient.name || recipient.phone} was given the same personal file as another contact. Each contact needs their own file: check the file names.`,
      );
    personal.add(recipient.fileId);
    return { ...recipient, fileName: fileInfo(recipient.fileId).filename };
  });
  return { shared, recipients: withFiles };
}

export function campaignFileIds(shared: string[], recipients: Array<{ fileId?: string }>): string[] {
  return [...shared, ...recipients.flatMap((recipient) => (recipient.fileId ? [recipient.fileId] : []))];
}
