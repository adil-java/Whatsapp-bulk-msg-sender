const DAY_MS = 24 * 60 * 60 * 1000;

export type PacerLimits = {
  batchSize: number;
  batchPauseMs: number;
  dailyLimit: number;
};

export type PacerOptions = {
  limits: () => PacerLimits;
  now?: () => number;
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Timestamps of messages sent earlier, e.g. loaded from disk. */
  history?: number[];
  /** Called after every successful send with the rolling 24-hour history. */
  onHistoryChange?: (history: number[]) => void;
};

export class DailyLimitError extends Error {
  constructor(
    readonly limit: number,
    readonly availableAt: Date,
    readonly needed = 1,
  ) {
    super(
      needed > 1
        ? `Not sent: this contact needs ${needed} messages (one per file), which would pass the daily safety limit of ${limit} messages. Sending can resume after ${availableAt.toLocaleString()}.`
        : `Not sent: the daily safety limit of ${limit} messages was reached. Sending can resume after ${availableAt.toLocaleString()}.`,
    );
    this.name = "DailyLimitError";
  }
}

/**
 * Thrown by a task that decides, once its turn comes, not to send (for example a
 * recipient removed while waiting). It does not count as a send, so the next
 * message does not wait an extra gap and the daily count is unchanged.
 */
export class SkippedSend extends Error {
  constructor() {
    super("Skipped before sending.");
    this.name = "SkippedSend";
  }
}

/**
 * Sends one message at a time for the whole app, whatever campaign it belongs to.
 * Every gap is the campaign delay plus up to 50% random extra, a longer random rest
 * follows each batch, and sends in any rolling 24 hours are capped.
 */
export class SendPacer {
  private queue: Promise<unknown> = Promise.resolve();
  private lastAttemptAt = 0;
  private attemptsSinceRest = 0;
  private sentAt: number[];
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: PacerOptions) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.sentAt = [...(options.history ?? [])];
  }

  /**
   * Queues a send. `onWait` receives the time the send is due to start, so the
   * caller can show it; `task` runs once the gap has passed. `messages` is how
   * many WhatsApp messages the task sends (one per file), for the daily limit.
   */
  run<T>(
    minDelayMs: number,
    task: () => Promise<T>,
    onWait?: (startsAt: Date) => void,
    messages = 1,
  ): Promise<T> {
    const turn = this.queue.then(() => this.take(minDelayMs, task, onWait, messages));
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  sentInLastDay(): number {
    this.prune();
    return this.sentAt.length;
  }

  private async take<T>(
    minDelayMs: number,
    task: () => Promise<T>,
    onWait?: (startsAt: Date) => void,
    messages = 1,
  ): Promise<T> {
    const { batchSize, batchPauseMs, dailyLimit } = this.options.limits();

    this.prune();
    // All of a contact's messages must fit, so nobody gets only some of their files.
    if (this.sentAt.length + messages > dailyLimit) {
      const freeAt = this.sentAt[Math.max(0, this.sentAt.length + messages - dailyLimit - 1)] ?? this.now();
      throw new DailyLimitError(dailyLimit, new Date(freeAt + DAY_MS), messages);
    }

    if (this.lastAttemptAt > 0) {
      const sinceLast = this.now() - this.lastAttemptAt;
      // A long idle period already counts as the rest.
      if (sinceLast >= batchPauseMs) this.attemptsSinceRest = 0;

      const resting = this.attemptsSinceRest >= batchSize;
      const gap = resting
        ? batchPauseMs * (1 + this.random())
        : minDelayMs * (1 + 0.5 * this.random());
      const wait = Math.round(gap - sinceLast);
      if (resting) this.attemptsSinceRest = 0;

      if (wait > 0) {
        onWait?.(new Date(this.now() + wait));
        await this.sleep(wait);
      }
    }

    let skipped = false;
    try {
      const result = await task();
      for (let sent = 0; sent < messages; sent += 1) this.sentAt.push(this.now());
      this.options.onHistoryChange?.([...this.sentAt]);
      return result;
    } catch (error) {
      skipped = error instanceof SkippedSend;
      throw error;
    } finally {
      if (!skipped) {
        this.lastAttemptAt = this.now();
        this.attemptsSinceRest += 1;
      }
    }
  }

  private prune(): void {
    const cutoff = this.now() - DAY_MS;
    while (this.sentAt.length > 0 && this.sentAt[0] <= cutoff) this.sentAt.shift();
  }
}
