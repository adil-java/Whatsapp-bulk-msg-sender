export type WhatsAppStatus =
  | "DISCONNECTED"
  | "STARTING"
  | "QR_REQUIRED"
  | "CODE_REQUIRED"
  | "AUTHENTICATING"
  | "CONNECTED"
  | "ERROR";

/** SKIPPED: removed from the campaign before it was sent. */
export type MessageState = "PENDING" | "SENDING" | "SENT" | "FAILED" | "SKIPPED";

export type Recipient = {
  phone: string;
  name?: string;
  /** From the CSV's file column: the name of this contact's own file. */
  file?: string;
  /** This contact's own file, once uploaded. */
  fileId?: string;
};

export type MessageResult = {
  phone: string;
  name?: string;
  /** This contact's own file, sent before the shared files. */
  fileId?: string;
  fileName?: string;
  status: MessageState;
  error?: string;
};

/** QUEUED: waiting for the campaign before it to finish. */
export type CampaignStatus = "QUEUED" | "PROCESSING" | "COMPLETED";

export type SendCampaign = {
  id: string;
  message: string;
  delayMs: number;
  /** Names of the files every contact gets. */
  files?: string[];
  /** Every contact also gets their own file. */
  personalFiles?: boolean;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  /** When the next message is due, while the campaign waits between sends. */
  nextSendAt?: string;
  status: CampaignStatus;
  results: MessageResult[];
};

export type ScheduledCampaignStatus = "SCHEDULED" | "QUEUED" | "PROCESSING" | "COMPLETED";

export type ScheduledCampaign = {
  id: string;
  recipients: Recipient[];
  message: string;
  delayMs: number;
  files?: string[];
  personalFiles?: boolean;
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
