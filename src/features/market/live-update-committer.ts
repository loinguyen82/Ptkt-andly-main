export interface CoalescedLiveCommitter<T> {
  push(value: T): void;
  flush(): void;
  cancel(): void;
}

interface CoalescedLiveCommitterOptions {
  now?: () => number;
  setTimeout?: (handler: () => void, timeout: number) => ReturnType<typeof globalThis.setTimeout>;
  clearTimeout?: (handle: ReturnType<typeof globalThis.setTimeout>) => void;
}

/**
 * Keep transport ingestion lossless while bounding how often React-facing
 * presentation state is committed. The first value is immediate; bursts are
 * collapsed to the newest trailing value.
 */
export function createCoalescedLiveCommitter<T>(
  commit: (value: T) => void,
  intervalMs: number,
  options: CoalescedLiveCommitterOptions = {},
): CoalescedLiveCommitter<T> {
  if (!Number.isFinite(intervalMs) || intervalMs < 1) {
    throw new Error("Live commit interval must be positive");
  }

  const now = options.now ?? (() => Date.now());
  const scheduleTimeout = options.setTimeout ?? ((handler, timeout) => globalThis.setTimeout(handler, timeout));
  const cancelTimeout = options.clearTimeout ?? ((handle) => globalThis.clearTimeout(handle));
  let lastCommittedAt: number | undefined;
  let pending: T | undefined;
  let hasPending = false;
  let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
  let cancelled = false;

  const commitPending = () => {
    timer = undefined;
    if (cancelled || !hasPending) return;
    const value = pending as T;
    pending = undefined;
    hasPending = false;
    lastCommittedAt = now();
    commit(value);
  };

  const schedule = () => {
    if (cancelled || timer !== undefined || !hasPending) return;
    const elapsed = lastCommittedAt === undefined ? intervalMs : Math.max(0, now() - lastCommittedAt);
    const delay = Math.max(0, intervalMs - elapsed);
    timer = scheduleTimeout(commitPending, delay);
  };

  return {
    push(value) {
      if (cancelled) return;
      if (lastCommittedAt === undefined || now() - lastCommittedAt >= intervalMs) {
        if (timer !== undefined) {
          cancelTimeout(timer);
          timer = undefined;
        }
        pending = undefined;
        hasPending = false;
        lastCommittedAt = now();
        commit(value);
        return;
      }
      pending = value;
      hasPending = true;
      schedule();
    },
    flush() {
      if (cancelled || !hasPending) return;
      if (timer !== undefined) {
        cancelTimeout(timer);
        timer = undefined;
      }
      commitPending();
    },
    cancel() {
      cancelled = true;
      pending = undefined;
      hasPending = false;
      if (timer !== undefined) cancelTimeout(timer);
      timer = undefined;
    },
  };
}
