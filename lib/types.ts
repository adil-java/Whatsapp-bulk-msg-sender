export type WhatsAppStatus =
  | "DISCONNECTED"
  | "STARTING"
  | "QR_REQUIRED"
  | "CODE_REQUIRED"
  | "AUTHENTICATING"
  | "CONNECTED"
  | "ERROR";

export type MessageState = "PENDING" | "SENDING" | "SENT" | "FAILED";

export type Recipient = {
  phone: string;
  name?: string;
};

export type MessageResult = {
  phone: string;
  name?: string;
  status: MessageState;
  error?: string;
};

export type CampaignStatus = "PROCESSING" | "COMPLETED";

export type SendCampaign = {
  id: string;
  message: string;
  delayMs: number;
  /** File name of the image sent with the message, if any. */
  imageName?: string;
  createdAt: string;
  completedAt?: string;
  /** When the next message is due, while the campaign waits between sends. */
  nextSendAt?: string;
  status: CampaignStatus;
  results: MessageResult[];
};

export type ScheduledCampaignStatus = "SCHEDULED" | "PROCESSING" | "COMPLETED";

export type ScheduledCampaign = {
  id: string;
  recipients: Recipient[];
  message: string;
  delayMs: number;
  imageName?: string;
  scheduledAt: string;
  createdAt: string;
  status: ScheduledCampaignStatus;
  campaignId?: string;
  results?: MessageResult[];
};

export type ConnectionSnapshot = {
  status: WhatsAppStatus;
  error?: string;
  hasQr: boolean;
  /** The 8-character code to type on the phone, while status is CODE_REQUIRED. */
  pairingCode?: string;
};
