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
  ) {
    super(
      `Not sent: the daily safety limit of ${limit} messages was reached. Sending can resume after ${availableAt.toLocaleString()}.`,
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
   * caller can show it; `task` runs once the gap has passed.
   */
  run<T>(minDelayMs: number, task: () => Promise<T>, onWait?: (startsAt: Date) => void): Promise<T> {
    const turn = this.queue.then(() => this.take(minDelayMs, task, onWait));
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
  ): Promise<T> {
    const { batchSize, batchPauseMs, dailyLimit } = this.options.limits();

    this.prune();
    if (this.sentAt.length >= dailyLimit) {
      throw new DailyLimitError(dailyLimit, new Date(this.sentAt[0] + DAY_MS));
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
      this.sentAt.push(this.now());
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
