import { describe, expect, it } from "vitest";
import { createCoalescedLiveCommitter } from "./live-update-committer";

describe("createCoalescedLiveCommitter", () => {
  it("commits the first value immediately and collapses a burst to the newest trailing value", () => {
    let now = 1_000;
    let scheduled: (() => void) | undefined;
    let scheduledDelay = -1;
    const commits: number[] = [];
    const committer = createCoalescedLiveCommitter((value: number) => commits.push(value), 1_000, {
      now: () => now,
      setTimeout: (handler, timeout) => {
        scheduled = handler;
        scheduledDelay = timeout;
        return 1 as ReturnType<typeof globalThis.setTimeout>;
      },
      clearTimeout: () => undefined,
    });

    committer.push(1);
    now = 1_200;
    committer.push(2);
    now = 1_400;
    committer.push(3);

    expect(commits).toEqual([1]);
    expect(scheduledDelay).toBe(800);
    now = 2_000;
    scheduled?.();
    expect(commits).toEqual([1, 3]);
  });

  it("commits immediately again once the interval has elapsed", () => {
    let now = 10_000;
    const commits: number[] = [];
    const committer = createCoalescedLiveCommitter((value: number) => commits.push(value), 1_000, {
      now: () => now,
      setTimeout: () => 1 as ReturnType<typeof globalThis.setTimeout>,
      clearTimeout: () => undefined,
    });

    committer.push(1);
    now = 11_000;
    committer.push(2);

    expect(commits).toEqual([1, 2]);
  });

  it("can flush the latest pending value before the interval ends", () => {
    let now = 5_000;
    const commits: number[] = [];
    const committer = createCoalescedLiveCommitter((value: number) => commits.push(value), 1_000, {
      now: () => now,
      setTimeout: () => 1 as ReturnType<typeof globalThis.setTimeout>,
      clearTimeout: () => undefined,
    });

    committer.push(1);
    now = 5_100;
    committer.push(2);
    now = 5_200;
    committer.push(3);
    committer.flush();

    expect(commits).toEqual([1, 3]);
  });

  it("drops pending values after cancellation", () => {
    let scheduled: (() => void) | undefined;
    const commits: number[] = [];
    const committer = createCoalescedLiveCommitter((value: number) => commits.push(value), 1_000, {
      now: () => 1_000,
      setTimeout: (handler) => {
        scheduled = handler;
        return 1 as ReturnType<typeof globalThis.setTimeout>;
      },
      clearTimeout: () => undefined,
    });

    committer.push(1);
    committer.push(2);
    committer.cancel();
    scheduled?.();

    expect(commits).toEqual([1]);
  });
});
