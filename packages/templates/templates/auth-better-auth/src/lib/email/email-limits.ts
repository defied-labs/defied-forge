import { createHash } from "node:crypto";

/**
 * Limits on what the app mails, whoever asks. Better Auth limits requests per client IP, and IPs are cheap to rotate:
 * without these, the resend and reset endpoints could mail one person without end, and sign-up could mail any number of
 * strangers through your Resend account (its bill, your domain's reputation). Both run after the response
 * (src/lib/auth.ts): a skipped email answers exactly like a sent one.
 */

/**
 * One address: what the resend button allows, for each kind of email. `total`: verification links to everyone together,
 * generous for real sign-ups and small for abuse, since addresses to sign up with are free to make up.
 */
export const EMAIL_LIMITS = { perAddress: 3, total: 30, windowMs: 10 * 60_000 } as const;

/**
 * Counted apart: anyone can have verification links sent, by signing up or to an unverified address, and that must not
 * use up the reset links owners ask for. Reset links have no total: they only go to accounts that exist, and with one
 * anybody could stop everyone's resets by asking for some for accounts of their own.
 */
export type EmailKind = "verification" | "password-reset";

type Where = { field: string; value: unknown; operator?: "gt" | "lt" | "lte" }[];
type Row = { key: string; count: number; lastRequest: number | bigint };

/** The Better Auth adapter calls used here (`(await getAuth().$context).adapter`): the counters share its rate_limit table. */
export type CapAdapter = Readonly<{
  findMany: (query: { model: string; where: Where }) => Promise<Row[]>;
  create: (query: { model: string; data: Row }) => Promise<unknown>;
  incrementOne: (query: {
    model: string;
    where: Where;
    increment: { count?: number };
    set?: { count?: number; lastRequest?: number };
  }) => Promise<unknown>;
}>;

const MODEL = "rateLimit";
/** Better Auth deletes rate_limit rows idle longer than its longest window (10 minutes): the same window here. */
const addressKey = (kind: EmailKind, email: string) =>
  `email-cap:${kind}:${createHash("sha256").update(email.trim().toLowerCase()).digest("hex")}`;
const TOTAL_KEY = "email-cap:total:verification";

/**
 * Counters in the rate_limit table: create, or reset after the window, or add one while under the limit, each a single
 * conditional write, so they hold across instances. `lastRequest` is when the window started, not the last email
 * (Better Auth's own limiter moves it each time): otherwise 30 sign-ups an hour would reach a limit of 30 in 10 minutes.
 * Windows are fixed, so around the end of one, the last emails of it and the first of the next can go out together.
 * Addresses are stored as hashes.
 */
export function emailCaps(adapter: CapAdapter, clock: () => number = Date.now) {
  const read = async (key: string) =>
    (await adapter.findMany({ model: MODEL, where: [{ field: "key", value: key }] }))[0];

  const consume = async (key: string, max: number, attempt = 0): Promise<boolean> => {
    if (attempt > 3) return false; // Contended: refuse rather than loop.
    const now = clock();
    const row = await read(key);
    if (!row) {
      try {
        await adapter.create({ model: MODEL, data: { key, count: 1, lastRequest: now } });
        return true;
      } catch (error) {
        if (!(await read(key))) throw error;
        return consume(key, max, attempt + 1); // Another request created it first.
      }
    }
    const last = Number(row.lastRequest);
    if (now - last >= EMAIL_LIMITS.windowMs) {
      const reset = await adapter.incrementOne({
        model: MODEL,
        where: [
          { field: "key", value: key },
          { field: "lastRequest", operator: "lte", value: last },
        ],
        increment: {},
        set: { count: 1, lastRequest: now },
      });
      return reset ? true : consume(key, max, attempt + 1);
    }
    const counted = await adapter.incrementOne({
      model: MODEL,
      where: [
        { field: "key", value: key },
        { field: "lastRequest", operator: "gt", value: now - EMAIL_LIMITS.windowMs },
        { field: "count", operator: "lt", value: max },
      ],
      increment: { count: 1 },
    });
    return Boolean(counted);
  };

  return {
    /** Whether an email of this kind to `email` may go out now; counts it if so. */
    allow: async (kind: EmailKind, email: string) =>
      (await consume(addressKey(kind, email), EMAIL_LIMITS.perAddress)) &&
      (kind === "password-reset" || consume(TOTAL_KEY, EMAIL_LIMITS.total)),
  };
}

/**
 * At most `concurrency` sends at once and `maxPending` waiting; anything more is dropped (and logged): a flood of
 * sign-ups can't pile up thousands of open requests to the mail provider. The returned promise never rejects.
 */
export function sendQueue(
  { concurrency, maxPending }: Readonly<{ concurrency: number; maxPending: number }>,
  log: (line: string) => void = console.error,
) {
  let running = 0;
  const waiting: (() => void)[] = [];
  const next = () => {
    if (running >= concurrency) return;
    const start = waiting.shift();
    if (start) start();
  };
  return (task: () => Promise<void>): Promise<void> => {
    if (running >= concurrency && waiting.length >= maxPending) {
      log("Email dropped: too many waiting to be sent.");
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const start = () => {
        running += 1;
        task()
          .catch((error) => log(`Email task failed: ${error instanceof Error ? error.message : String(error)}`))
          .finally(() => {
            running -= 1;
            resolve();
            next();
          });
      };
      waiting.push(start);
      next();
    });
  };
}
