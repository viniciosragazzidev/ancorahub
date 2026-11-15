import { describe, expect, it } from "vitest";

import { tryDistributionPickLock, tryDistributionPickLockOnce } from "./distribution-pick-lock";
import { isDeferredDistributionReason, isHeldDistributionReason, PICK_LOCK_BUSY_REASON, PICK_LOCK_BUSY_RETRY_MS } from "./domain";

type Tx = Parameters<typeof tryDistributionPickLockOnce>[0];

/**
 * Fake transaction: each `pg_try_advisory_xact_lock` call answers the next value of `answers`
 * (the last one repeats); every other statement (pg_sleep) returns no rows. Records each statement.
 */
function fakeTx(answers: boolean[]) {
  const statements: string[] = [];
  let lockCalls = 0;
  const execute = async (query: unknown) => {
    const text = JSON.stringify(query, (_key, value) => (typeof value === "bigint" ? String(value) : value));
    statements.push(text);
    if (!text.includes("pg_try_advisory_xact_lock")) return [];
    const answer = answers[Math.min(lockCalls, answers.length - 1)];
    lockCalls += 1;
    return [{ locked: answer }];
  };
  return { statements, tx: { execute } as unknown as Tx };
}

const sleepCalls = (statements: string[]) => statements.filter((statement) => statement.includes("pg_sleep")).length;

describe("tryDistributionPickLockOnce (offer loop: one attempt, never waits)", () => {
  it("returns true when the lock is free, after a single statement", async () => {
    const { statements, tx } = fakeTx([true]);
    await expect(tryDistributionPickLockOnce(tx, "tenant-a")).resolves.toBe(true);
    expect(statements).toHaveLength(1);
    expect(sleepCalls(statements)).toBe(0);
  });

  it("returns false when another transaction holds the lock, without retrying or sleeping", async () => {
    const { statements, tx } = fakeTx([false]);
    await expect(tryDistributionPickLockOnce(tx, "tenant-a")).resolves.toBe(false);
    expect(statements).toHaveLength(1);
    expect(sleepCalls(statements)).toBe(0);
  });
});

describe("tryDistributionPickLock (manager actions: bounded wait, unchanged)", () => {
  it("gets the lock after a busy attempt, sleeping between attempts", async () => {
    const { statements, tx } = fakeTx([false, false, true]);
    await expect(tryDistributionPickLock(tx, "tenant-a")).resolves.toBe(true);
    expect(sleepCalls(statements)).toBe(2);
  });

  it("gives up after 10 attempts, with 9 sleeps between them", async () => {
    const { statements, tx } = fakeTx([false]);
    await expect(tryDistributionPickLock(tx, "tenant-a")).resolves.toBe(false);
    expect(statements.filter((s) => s.includes("pg_try_advisory_xact_lock"))).toHaveLength(10);
    expect(sleepCalls(statements)).toBe(9);
  });
});

describe("PICK_LOCK_BUSY_REASON (busy lock hands the lead back to the queue)", () => {
  it("is deferred, so it does not use up a job attempt", () => {
    expect(isDeferredDistributionReason(PICK_LOCK_BUSY_REASON)).toBe(true);
  });

  it("is not a held reason (held reasons use a different retry and code)", () => {
    expect(isHeldDistributionReason(PICK_LOCK_BUSY_REASON)).toBe(false);
  });

  it("retries shortly (2 to 5 s)", () => {
    expect(PICK_LOCK_BUSY_RETRY_MS).toBeGreaterThanOrEqual(2_000);
    expect(PICK_LOCK_BUSY_RETRY_MS).toBeLessThanOrEqual(5_000);
  });
});
