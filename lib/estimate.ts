/** Sending settings the page needs for estimates and warnings. */
export type SendingUsage = {
  sentToday: number;
  dailyLimit: number;
  batchSize: number;
  batchPauseSeconds: number;
};

/**
 * Roughly how long a campaign takes: each gap averages the delay plus 25% (the
 * random extra is 0–50%), each batch rest averages 1.5× the pause, and sending
 * itself takes about two seconds.
 */
export function estimateCampaignMs(
  recipients: number,
  delaySeconds: number,
  batchSize: number,
  batchPauseSeconds: number,
): number {
  if (recipients <= 0) return 0;
  const gaps = recipients - 1;
  const rests = batchSize > 0 ? Math.floor(gaps / batchSize) : 0;
  const gapSeconds = (gaps - rests) * delaySeconds * 1.25 + rests * batchPauseSeconds * 1.5;
  return Math.round((gapSeconds + recipients * 2) * 1000);
}

export function formatDuration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `about ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `about ${hours} h ${rest} min` : `about ${hours} h`;
}
