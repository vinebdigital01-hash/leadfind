export type QueuePriority = 'high' | 'normal';

export interface RateLimitQueueConfig {
  id: string;
  name: string;
  maxConcurrency: number;
  minIntervalMs: number;
  maxPerMinute: number;
  maxPerHour: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  maxAutoWaitSeconds?: number;
}

export interface EnqueueOptions {
  priority?: QueuePriority;
  dedupeKey?: string;
  label?: string;
  tag?: string;
}

export interface QueueSnapshot {
  id: string;
  name: string;
  queued: number;
  inFlight: number;
  total: number;
  completed: number;
  failed: number;
  retrying: number;
  paused: boolean;
  isActive: boolean;
  cooldownSeconds: number;
  cooldownReason: 'rate_limit' | 'pacing' | null;
  windowUsedMinute: number;
  windowLimitMinute: number;
  windowUsedHour: number;
  windowLimitHour: number;
  activeLabel: string | null;
  lastNotice: string | null;
}

export class RateLimitError extends Error {
  public readonly retryAfterSeconds: number;
  public readonly statusCode: number;

  constructor(retryAfterSeconds = 15, message?: string, statusCode = 429) {
    super(
      message ||
        `Rate limit reached. Retrying in ${Math.max(1, Math.ceil(retryAfterSeconds))}s.`
    );
    this.name = 'RateLimitError';
    this.retryAfterSeconds = Math.max(1, Math.min(3600, Math.ceil(retryAfterSeconds)));
    this.statusCode = statusCode;
  }
}

export class QueueCancelledError extends Error {
  constructor(message = 'Queued request cancelled') {
    super(message);
    this.name = 'QueueCancelledError';
  }
}

export function isQueueCancelledError(err: unknown): err is QueueCancelledError {
  return err instanceof QueueCancelledError || (err instanceof Error && err.name === 'QueueCancelledError');
}

export function isRateLimitError(err: unknown): err is RateLimitError {
  return err instanceof RateLimitError || (err instanceof Error && err.name === 'RateLimitError');
}

export function parseRetryAfterSeconds(
  res: Response,
  body?: { retryAfterSeconds?: unknown } | null,
  fallbackSeconds = 15
): number {
  const fromBody = Number(body?.retryAfterSeconds);
  if (Number.isFinite(fromBody) && fromBody > 0) {
    return Math.max(1, Math.min(3600, Math.ceil(fromBody)));
  }

  const header = res.headers.get('Retry-After') || res.headers.get('retry-after');
  if (header) {
    const asNumber = Number(header.trim());
    if (Number.isFinite(asNumber) && asNumber > 0) {
      return Math.max(1, Math.min(3600, Math.ceil(asNumber)));
    }
    const asDate = Date.parse(header);
    if (Number.isFinite(asDate)) {
      const diffSeconds = Math.ceil((asDate - Date.now()) / 1000);
      if (diffSeconds > 0) {
        return Math.max(1, Math.min(3600, diffSeconds));
      }
    }
  }

  return fallbackSeconds;
}

interface QueueEntry<TResult> {
  id: number;
  fn: () => Promise<TResult>;
  priority: QueuePriority;
  dedupeKey?: string;
  label?: string;
  tag?: string;
  attempts: number;
  enqueuedAt: number;
  resolvers: Array<{
    resolve: (value: TResult) => void;
    reject: (reason?: unknown) => void;
  }>;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

export class RateLimitedQueue {
  private config: Required<RateLimitQueueConfig>;
  private queue: Array<QueueEntry<unknown>> = [];
  private inFlightCount = 0;
  private inFlightByKey = new Map<string, QueueEntry<unknown>>();
  private activeLabels = new Map<number, string>();
  private dispatchTimestamps: number[] = [];
  private lastDispatchAt = 0;
  private cooldownUntil = 0;
  private cooldownReason: 'rate_limit' | 'pacing' | null = null;
  private paused = false;
  private nextEntryId = 1;

  private sessionTotal = 0;
  private sessionCompleted = 0;
  private sessionFailed = 0;
  private sessionRetrying = 0;
  private lastNotice: string | null = null;

  private pumpTimer: ReturnType<typeof setTimeout> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<() => void>();
  private cachedSnapshot: QueueSnapshot | null = null;

  constructor(config: RateLimitQueueConfig) {
    this.config = {
      ...config,
      maxRetries: config.maxRetries ?? 3,
      baseBackoffMs: config.baseBackoffMs ?? 4000,
      maxAutoWaitSeconds: config.maxAutoWaitSeconds ?? 95,
    };
    this.dispatchTimestamps = this.loadPersistedTimestamps();
  }

  private get storageKey(): string {
    return `leadfind_rlq_v1_${this.config.id}`;
  }

  private loadPersistedTimestamps(): number[] {
    if (typeof window === 'undefined' || !window.sessionStorage) return [];
    try {
      const raw = window.sessionStorage.getItem(this.storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const cutoff = Date.now() - HOUR_MS;
      return parsed
        .map((n) => Number(n))
        .filter((n) => Number.isFinite(n) && n > cutoff)
        .sort((a, b) => a - b);
    } catch {
      return [];
    }
  }

  private persistTimestamps(): void {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    try {
      window.sessionStorage.setItem(
        this.storageKey,
        JSON.stringify(this.dispatchTimestamps)
      );
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  private pruneTimestamps(now: number): void {
    const hourCutoff = now - HOUR_MS;
    if (
      this.dispatchTimestamps.length > 0 &&
      this.dispatchTimestamps[0] <= hourCutoff
    ) {
      this.dispatchTimestamps = this.dispatchTimestamps.filter(
        (ts) => ts > hourCutoff
      );
    }
  }

  private recordDispatch(now: number): void {
    this.pruneTimestamps(now);
    this.dispatchTimestamps.push(now);
    this.lastDispatchAt = now;
    this.persistTimestamps();
  }

  private getWindowCounts(now: number): { minute: number; hour: number } {
    this.pruneTimestamps(now);
    const minuteCutoff = now - MINUTE_MS;
    let minute = 0;
    for (let i = this.dispatchTimestamps.length - 1; i >= 0; i--) {
      if (this.dispatchTimestamps[i] > minuteCutoff) {
        minute++;
      } else {
        break;
      }
    }
    return {
      minute,
      hour: this.dispatchTimestamps.length,
    };
  }

  private computeNextDelayMs(now: number): {
    delayMs: number;
    reason: 'rate_limit' | 'pacing' | null;
  } {
    this.pruneTimestamps(now);
    let delayMs = 0;
    let reason: 'rate_limit' | 'pacing' | null = null;

    if (this.cooldownUntil > now) {
      delayMs = Math.max(delayMs, this.cooldownUntil - now);
      reason = this.cooldownReason ?? 'rate_limit';
    }

    if (this.lastDispatchAt > 0 && this.config.minIntervalMs > 0) {
      const spacingRemaining =
        this.lastDispatchAt + this.config.minIntervalMs - now;
      if (spacingRemaining > delayMs) {
        delayMs = spacingRemaining;
        if (!reason) reason = 'pacing';
      }
    }

    const minuteCutoff = now - MINUTE_MS;
    const recentMinute = this.dispatchTimestamps.filter(
      (ts) => ts > minuteCutoff
    );
    if (recentMinute.length >= this.config.maxPerMinute) {
      const waitMinute = recentMinute[0] + MINUTE_MS - now + 75;
      if (waitMinute > delayMs) {
        delayMs = waitMinute;
        reason = 'pacing';
      }
    }

    if (this.dispatchTimestamps.length >= this.config.maxPerHour) {
      const waitHour = this.dispatchTimestamps[0] + HOUR_MS - now + 100;
      if (waitHour > delayMs) {
        delayMs = waitHour;
        reason = 'pacing';
      }
    }

    return { delayMs: Math.max(0, delayMs), reason };
  }

  private emit(): void {
    this.cachedSnapshot = null;
    this.syncTickTimer();
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Ignore subscriber error
      }
    }
  }

  private syncTickTimer(): void {
    const now = Date.now();
    const { delayMs } = this.computeNextDelayMs(now);
    const needsTick =
      (this.queue.length > 0 && !this.paused && delayMs >= 1000) ||
      this.cooldownUntil > now;

    if (needsTick && !this.tickTimer) {
      this.tickTimer = setInterval(() => {
        const cur = Date.now();
        if (this.cooldownUntil > 0 && cur >= this.cooldownUntil) {
          this.cooldownUntil = 0;
          this.cooldownReason = null;
          this.lastNotice = null;
        }
        this.emit();
        if (!this.paused && this.queue.length > 0) {
          this.pump();
        }
      }, 1000);
    } else if (!needsTick && this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): QueueSnapshot => {
    if (this.cachedSnapshot) return this.cachedSnapshot;
    const now = Date.now();
    const { minute, hour } = this.getWindowCounts(now);
    const { delayMs, reason } = this.computeNextDelayMs(now);
    const cooldownSeconds =
      delayMs >= 1000 && (this.queue.length > 0 || this.cooldownUntil > now)
        ? Math.ceil(delayMs / 1000)
        : 0;
    const firstActiveLabel =
      this.activeLabels.values().next().value ??
      this.queue[0]?.label ??
      null;

    const isActive =
      this.queue.length > 0 ||
      this.inFlightCount > 0 ||
      this.paused ||
      cooldownSeconds > 0;

    this.cachedSnapshot = {
      id: this.config.id,
      name: this.config.name,
      queued: this.queue.length,
      inFlight: this.inFlightCount,
      total: this.sessionTotal,
      completed: this.sessionCompleted,
      failed: this.sessionFailed,
      retrying: this.sessionRetrying,
      paused: this.paused,
      isActive,
      cooldownSeconds,
      cooldownReason: cooldownSeconds > 0 ? reason : null,
      windowUsedMinute: minute,
      windowLimitMinute: this.config.maxPerMinute,
      windowUsedHour: hour,
      windowLimitHour: this.config.maxPerHour,
      activeLabel: firstActiveLabel,
      lastNotice: this.lastNotice,
    };
    return this.cachedSnapshot;
  };

  public updateLimits(
    patch: Partial<
      Pick<
        RateLimitQueueConfig,
        | 'maxConcurrency'
        | 'minIntervalMs'
        | 'maxPerMinute'
        | 'maxPerHour'
        | 'maxRetries'
        | 'maxAutoWaitSeconds'
      >
    >
  ): void {
    this.config = {
      ...this.config,
      ...patch,
    };
    this.emit();
    this.pump();
  }

  public pause(notice?: string): void {
    this.paused = true;
    if (notice) this.lastNotice = notice;
    if (this.pumpTimer) {
      clearTimeout(this.pumpTimer);
      this.pumpTimer = null;
    }
    this.emit();
  }

  public resume(): void {
    this.paused = false;
    if (this.cooldownUntil <= Date.now()) {
      this.lastNotice = null;
    }
    this.emit();
    this.pump();
  }

  public clearQueued(reason = 'Queue cleared by user'): number {
    if (this.pumpTimer) {
      clearTimeout(this.pumpTimer);
      this.pumpTimer = null;
    }
    const removed = this.queue.splice(0, this.queue.length);
    const err = new QueueCancelledError(reason);
    for (const entry of removed) {
      for (const r of entry.resolvers) {
        r.reject(err);
      }
    }
    if (this.inFlightCount === 0) {
      this.paused = false;
      this.cooldownUntil = 0;
      this.cooldownReason = null;
      this.lastNotice = null;
      this.sessionTotal = 0;
      this.sessionCompleted = 0;
      this.sessionFailed = 0;
      this.sessionRetrying = 0;
    } else {
      this.sessionTotal = Math.max(
        this.sessionCompleted + this.sessionFailed + this.inFlightCount,
        this.sessionTotal - removed.length
      );
      this.paused = false;
    }
    this.emit();
    return removed.length;
  }

  public clearByTag(tag: string, reason = 'Batch replaced'): number {
    const kept: Array<QueueEntry<unknown>> = [];
    const removed: Array<QueueEntry<unknown>> = [];
    for (const entry of this.queue) {
      if (entry.tag === tag) {
        removed.push(entry);
      } else {
        kept.push(entry);
      }
    }
    if (removed.length === 0) return 0;
    this.queue = kept;
    const err = new QueueCancelledError(reason);
    for (const entry of removed) {
      for (const r of entry.resolvers) {
        r.reject(err);
      }
    }
    this.sessionTotal = Math.max(
      this.sessionCompleted + this.sessionFailed + this.inFlightCount + this.queue.length,
      this.sessionTotal - removed.length
    );
    this.emit();
    return removed.length;
  }

  public enqueue<TResult>(
    fn: () => Promise<TResult>,
    options: EnqueueOptions = {}
  ): Promise<TResult> {
    const priority: QueuePriority = options.priority ?? 'normal';
    const dedupeKey = options.dedupeKey?.trim() || undefined;

    if (dedupeKey) {
      const existingInFlight = this.inFlightByKey.get(dedupeKey) as
        | QueueEntry<TResult>
        | undefined;
      if (existingInFlight) {
        return new Promise<TResult>((resolve, reject) => {
          existingInFlight.resolvers.push({ resolve, reject });
        });
      }

      const existingIdx = this.queue.findIndex(
        (item) => item.dedupeKey === dedupeKey
      );
      if (existingIdx !== -1) {
        const existing = this.queue[existingIdx] as QueueEntry<TResult>;
        if (priority === 'high' && existing.priority !== 'high') {
          existing.priority = 'high';
          this.queue.splice(existingIdx, 1);
          this.insertEntry(existing as QueueEntry<unknown>);
          this.emit();
        }
        return new Promise<TResult>((resolve, reject) => {
          existing.resolvers.push({ resolve, reject });
        });
      }
    }

    // Reset session counters when starting a fresh batch from idle
    if (
      this.queue.length === 0 &&
      this.inFlightCount === 0 &&
      !this.paused &&
      this.cooldownUntil <= Date.now()
    ) {
      this.sessionTotal = 0;
      this.sessionCompleted = 0;
      this.sessionFailed = 0;
      this.sessionRetrying = 0;
      this.lastNotice = null;
    }

    this.sessionTotal += 1;

    return new Promise<TResult>((resolve, reject) => {
      const entry: QueueEntry<TResult> = {
        id: this.nextEntryId++,
        fn,
        priority,
        dedupeKey,
        label: options.label,
        tag: options.tag,
        attempts: 0,
        enqueuedAt: Date.now(),
        resolvers: [{ resolve, reject }],
      };
      this.insertEntry(entry as QueueEntry<unknown>);
      this.emit();
      this.pump();
    });
  }

  private insertEntry(entry: QueueEntry<unknown>, toFront = false): void {
    if (toFront) {
      if (entry.priority === 'high') {
        this.queue.unshift(entry);
        return;
      }
      const firstNormalIdx = this.queue.findIndex(
        (item) => item.priority !== 'high'
      );
      if (firstNormalIdx === -1) {
        this.queue.push(entry);
      } else {
        this.queue.splice(firstNormalIdx, 0, entry);
      }
      return;
    }

    if (entry.priority === 'high') {
      const firstNormalIdx = this.queue.findIndex(
        (item) => item.priority !== 'high'
      );
      if (firstNormalIdx === -1) {
        this.queue.push(entry);
      } else {
        this.queue.splice(firstNormalIdx, 0, entry);
      }
    } else {
      this.queue.push(entry);
    }
  }

  private schedulePump(delayMs: number): void {
    if (this.pumpTimer) {
      clearTimeout(this.pumpTimer);
      this.pumpTimer = null;
    }
    this.pumpTimer = setTimeout(() => {
      this.pumpTimer = null;
      this.pump();
    }, Math.max(25, delayMs));
  }

  private pump(): void {
    if (this.paused) return;
    if (this.queue.length === 0) return;

    while (
      !this.paused &&
      this.queue.length > 0 &&
      this.inFlightCount < this.config.maxConcurrency
    ) {
      const now = Date.now();
      const { delayMs, reason } = this.computeNextDelayMs(now);
      if (delayMs > 0) {
        if (reason === 'pacing' && delayMs >= 1000 && !this.lastNotice) {
          this.lastNotice = `Pacing requests to stay under API rate limits (${Math.ceil(
            delayMs / 1000
          )}s)...`;
        }
        this.schedulePump(delayMs);
        this.emit();
        return;
      }

      if (this.cooldownUntil > 0 && now >= this.cooldownUntil) {
        this.cooldownUntil = 0;
        this.cooldownReason = null;
        this.lastNotice = null;
      }

      const entry = this.queue.shift();
      if (!entry) break;
      this.dispatchEntry(entry);
    }
  }

  private dispatchEntry(entry: QueueEntry<unknown>): void {
    const now = Date.now();
    this.recordDispatch(now);
    this.inFlightCount += 1;
    entry.attempts += 1;
    if (entry.label) {
      this.activeLabels.set(entry.id, entry.label);
    }
    if (entry.dedupeKey) {
      this.inFlightByKey.set(entry.dedupeKey, entry);
    }
    this.emit();

    void (async () => {
      try {
        const result = await entry.fn();
        this.sessionCompleted += 1;
        for (const r of entry.resolvers) {
          r.resolve(result);
        }
      } catch (err) {
        if (isRateLimitError(err)) {
          const backoffSeconds = Math.ceil(
            (this.config.baseBackoffMs * Math.pow(2, entry.attempts - 1) +
              Math.floor(Math.random() * 800)) /
              1000
          );
          const waitSeconds = Math.max(err.retryAfterSeconds, backoffSeconds);
          const canAutoRetry =
            entry.attempts <= this.config.maxRetries &&
            waitSeconds <= this.config.maxAutoWaitSeconds;

          this.cooldownUntil = Math.max(
            this.cooldownUntil,
            Date.now() + waitSeconds * 1000
          );
          this.cooldownReason = 'rate_limit';

          if (canAutoRetry) {
            this.sessionRetrying += 1;
            this.lastNotice = `Rate limit hit — cooling down ${waitSeconds}s before auto-resuming.`;
            this.insertEntry(entry, true);
            return;
          }

          // Long lockout (e.g. hourly free cap exhausted) or retries exhausted
          this.sessionFailed += 1;
          this.lastNotice =
            waitSeconds > this.config.maxAutoWaitSeconds
              ? `Hourly rate limit reached. Paused to prevent failed requests (${Math.ceil(
                  waitSeconds / 60
                )}m reset).`
              : err.message;
          if (waitSeconds > this.config.maxAutoWaitSeconds) {
            this.paused = true;
          }
          for (const r of entry.resolvers) {
            r.reject(err);
          }
          return;
        }

        this.sessionFailed += 1;
        for (const r of entry.resolvers) {
          r.reject(err);
        }
      } finally {
        this.inFlightCount = Math.max(0, this.inFlightCount - 1);
        this.activeLabels.delete(entry.id);
        if (entry.dedupeKey && this.inFlightByKey.get(entry.dedupeKey) === entry) {
          this.inFlightByKey.delete(entry.dedupeKey);
        }
        this.emit();
        this.pump();
      }
    })();
  }
}

export const SOCIAL_QUEUE_LIMITS_PAID = {
  maxConcurrency: 2,
  minIntervalMs: 1200,
  maxPerMinute: 36,
  maxPerHour: 220,
  maxRetries: 3,
  maxAutoWaitSeconds: 95,
} as const;

export const SOCIAL_QUEUE_LIMITS_FREE = {
  maxConcurrency: 1,
  minIntervalMs: 1800,
  maxPerMinute: 12,
  maxPerHour: 26,
  maxRetries: 2,
  maxAutoWaitSeconds: 75,
} as const;

export const EMAIL_VERIFY_QUEUE_LIMITS = {
  maxConcurrency: 1,
  minIntervalMs: 1500,
  maxPerMinute: 15,
  maxPerHour: 100,
  maxRetries: 3,
  maxAutoWaitSeconds: 95,
} as const;

export const socialEnrichmentQueue = new RateLimitedQueue({
  id: 'social_enrichment',
  name: 'Email & Social Enrichment',
  ...SOCIAL_QUEUE_LIMITS_FREE,
});

export const emailVerifyQueue = new RateLimitedQueue({
  id: 'email_verify',
  name: 'Bulk Email MX Verifier',
  ...EMAIL_VERIFY_QUEUE_LIMITS,
});

export function configureEnrichmentLimits(hasUnlimitedPlan: boolean): void {
  socialEnrichmentQueue.updateLimits(
    hasUnlimitedPlan ? SOCIAL_QUEUE_LIMITS_PAID : SOCIAL_QUEUE_LIMITS_FREE
  );
}
