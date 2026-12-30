import { describe, expect, it } from "vitest";
import { type CapAdapter, emailCaps, sendQueue } from "./email-limits";

// lastRequest as Better Auth's rate_limit rows have it (a bigint column on some databases).
type Row = { key: string; count: number; lastRequest: number | bigint };

/** The rate_limit table in memory, with the three adapter calls emailCaps makes (Better Auth's semantics). */
function memoryAdapter(): CapAdapter & { rows: Map<string, Row> } {
  const rows = new Map<string, Row>();
  type Where = { field: string; value: unknown; operator?: string }[];
  const matches = (row: Record<string, unknown>, where: Where) =>
    where.every(({ field, value, operator }) => {
      const actual = row[field] as number;
      if (operator === "gt") return actual > (value as number);
      if (operator === "lt") return actual < (value as number);
      if (operator === "lte") return actual <= (value as number);
      return actual === value;
    });
  return {
    rows,
    findMany: async ({ where }) => [...rows.values()].filter((row) => matches(row, where)),
    create: async ({ data }) => {
      if (rows.has(data.key)) throw new Error("duplicate key");
      rows.set(data.key, { ...data });
      return data;
    },
    incrementOne: async ({ where, increment, set }) => {
      const row = [...rows.values()].find((candidate) => matches(candidate, where));
      if (!row) return null;
      const next = { ...row, ...set, count: (set?.count ?? row.count) + (increment.count ?? 0) };
      rows.set(row.key, next);
      return next;
    },
  };
}

describe("emailCaps", () => {
  it("allows 3 emails per address per 10 minutes, then none until the window has passed", async () => {
    let now = 1_000_000;
    const caps = emailCaps(memoryAdapter(), () => now);
    const sent = [];
    for (let i = 0; i < 5; i++) sent.push(await caps.allow("verification", "ada@example.com"));
    expect(sent).toEqual([true, true, true, false, false]);
    expect(await caps.allow("verification", "bob@example.com")).toBe(true);
    now += 10 * 60_000 - 1;
    expect(await caps.allow("verification", "ada@example.com")).toBe(false);
    now += 1;
    expect(await caps.allow("verification", "ada@example.com")).toBe(true);
  });

  it("counts the address case-insensitively and stores no address, only a hash", async () => {
    const adapter = memoryAdapter();
    const caps = emailCaps(adapter, () => 0);
    for (const email of ["Ada@Example.com", "ada@example.com", "ADA@EXAMPLE.COM"])
      await caps.allow("verification", email);
    expect(await caps.allow("verification", "ada@example.com")).toBe(false);
    expect([...adapter.rows.keys()].join(" ")).not.toMatch(/ada|example/i);
  });

  it("counts reset and verification links apart: using up one leaves the other", async () => {
    const caps = emailCaps(memoryAdapter(), () => 0);
    for (let i = 0; i < 4; i++) await caps.allow("verification", "ada@example.com");
    const resets = [];
    for (let i = 0; i < 4; i++) resets.push(await caps.allow("password-reset", "ada@example.com"));
    expect(resets).toEqual([true, true, true, false]);
  });

  it("stops verification links once the app sent 30 in 10 minutes, whatever the addresses", async () => {
    const caps = emailCaps(memoryAdapter(), () => 0);
    const sent = [];
    for (let i = 0; i < 32; i++) sent.push(await caps.allow("verification", `user${i}@example.com`));
    expect(sent.filter(Boolean)).toHaveLength(30);
    expect(sent.slice(30)).toEqual([false, false]);
    expect(await caps.allow("password-reset", "user0@example.com")).toBe(true);
  });

  it("starts over every 10 minutes: steady sign-ups never add up to the limit", async () => {
    let now = 1_000_000;
    const caps = emailCaps(memoryAdapter(), () => now);
    const sent = [];
    for (let i = 0; i < 90; i++) {
      sent.push(await caps.allow("verification", `user${i}@example.com`));
      now += 60_000; // One a minute: 10 in any 10 minutes.
    }
    expect(sent.every(Boolean)).toBe(true);
  });

  // A total here would let anyone stop everyone's resets, by asking for some for accounts of their own.
  it("has no total for password resets: only the limit per address", async () => {
    const caps = emailCaps(memoryAdapter(), () => 0);
    const sent = [];
    for (let i = 0; i < 40; i++) sent.push(await caps.allow("password-reset", `user${i}@example.com`));
    expect(sent.every(Boolean)).toBe(true);
    expect(await caps.allow("verification", "ada@example.com")).toBe(true);
  });
});

describe("emailCaps under load", () => {
  it("holds the limit for requests that arrive together, in a new window and after one", async () => {
    let now = 0;
    const caps = emailCaps(memoryAdapter(), () => now);
    const burst = async () => {
      const all = Array.from({ length: 6 }, () => caps.allow("password-reset", "ada@example.com"));
      return (await Promise.all(all)).filter(Boolean).length;
    };
    expect(await burst()).toBe(3);
    now = 10 * 60_000;
    expect(await burst()).toBe(3);
  });

  it("refuses when the counter keeps changing under it", async () => {
    const contended: CapAdapter = {
      ...memoryAdapter(),
      findMany: async () => [{ key: "k", count: 0, lastRequest: 0 }],
      incrementOne: async () => null,
    };
    expect(await emailCaps(contended, () => 10 * 60_000).allow("password-reset", "ada@example.com")).toBe(false);
  });
});

describe("sendQueue", () => {
  it("runs at most `concurrency` sends at once and drops what doesn't fit in the queue", async () => {
    const dropped: string[] = [];
    const queue = sendQueue({ concurrency: 2, maxPending: 3 }, (line) => dropped.push(line));
    let running = 0;
    let peak = 0;
    const releases: (() => void)[] = [];
    const task = () =>
      new Promise<void>((resolve) => {
        running += 1;
        peak = Math.max(peak, running);
        releases.push(() => {
          running -= 1;
          resolve();
        });
      });
    const all = Array.from({ length: 6 }, () => queue(task));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(peak).toBe(2);
    expect(dropped).toHaveLength(1);
    while (releases.length > 0) {
      releases.shift()?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await Promise.all(all);
    expect(peak).toBe(2);
  });

  it("keeps going after a send that throws", async () => {
    const queue = sendQueue({ concurrency: 1, maxPending: 5 }, () => {});
    const order: string[] = [];
    await Promise.all([
      queue(async () => {
        throw new Error("boom");
      }),
      queue(async () => {
        order.push("second");
      }),
    ]);
    expect(order).toEqual(["second"]);
  });
});
