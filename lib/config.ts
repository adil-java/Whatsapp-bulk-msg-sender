function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** Shortest gap allowed between two messages. Lower values look automated. */
export const MIN_MESSAGE_DELAY_SECONDS = 10;
export const MAX_MESSAGE_DELAY_SECONDS = 300;
export const DEFAULT_MESSAGE_DELAY_SECONDS = 15;

export function getMessageDelayMs(): number {
  const configured = positiveInteger(process.env.MESSAGE_DELAY_MS, DEFAULT_MESSAGE_DELAY_SECONDS * 1000);
  return Math.min(
    Math.max(configured, MIN_MESSAGE_DELAY_SECONDS * 1000),
    MAX_MESSAGE_DELAY_SECONDS * 1000,
  );
}

export function parseMessageDelayMs(value: unknown): number {
  if (value === undefined) return getMessageDelayMs();
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < MIN_MESSAGE_DELAY_SECONDS ||
    value > MAX_MESSAGE_DELAY_SECONDS
  ) {
    throw new Error(
      `Message delay must be a whole number between ${MIN_MESSAGE_DELAY_SECONDS} and ${MAX_MESSAGE_DELAY_SECONDS} seconds.`,
    );
  }
  return value * 1000;
}

/** Most recipients in one campaign. Unlimited unless MAX_RECIPIENTS is set. */
export function getMaxRecipients(): number {
  return positiveInteger(process.env.MAX_RECIPIENTS, Number.POSITIVE_INFINITY);
}

/** Messages sent before a longer rest. */
export function getBatchSize(): number {
  return positiveInteger(process.env.BATCH_SIZE, 10);
}

/** Shortest rest after a batch; the actual rest is randomized up to twice this. */
export function getBatchPauseMs(): number {
  return Math.max(positiveInteger(process.env.BATCH_PAUSE_SECONDS, 120), 60) * 1000;
}

/** Most messages sent in any rolling 24 hours, across all campaigns. */
export function getDailyMessageLimit(): number {
  return positiveInteger(process.env.DAILY_MESSAGE_LIMIT, 100);
}

export function requireConsent(value: unknown): void {
  if (value !== true) {
    throw new Error("Confirm that every recipient agreed to receive WhatsApp messages from you.");
  }
}
