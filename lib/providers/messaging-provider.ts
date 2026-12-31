import type { Attachment } from "@/lib/attachment-limits";
import type { ConnectionSnapshot } from "@/lib/types";

export interface MessagingProvider {
  connect(options?: { phoneNumber?: string }): Promise<void>;
  /** Resolves false when the phone could not be told, so it still lists this device. */
  disconnect(): Promise<boolean>;
  getSnapshot(): ConnectionSnapshot;
  getQrDataUrl(): string | null;
  sendMessage(phone: string, message: string, attachments?: Attachment[]): Promise<void>;
}

