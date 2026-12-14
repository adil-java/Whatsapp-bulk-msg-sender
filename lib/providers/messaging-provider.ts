import type { ImageAttachment } from "@/lib/image-limits";
import type { ConnectionSnapshot } from "@/lib/types";

export interface MessagingProvider {
  connect(options?: { phoneNumber?: string }): Promise<void>;
  disconnect(): Promise<void>;
  getSnapshot(): ConnectionSnapshot;
  getQrDataUrl(): string | null;
  sendMessage(phone: string, message: string, image?: ImageAttachment): Promise<void>;
}

