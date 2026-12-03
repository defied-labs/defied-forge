export type Health = { ok: boolean };

/** What GET /health reports. Add checks here (a queue, a cache, a third-party API) as the API grows. */
export function health(): Promise<Health> {
  return Promise.resolve({ ok: true });
}
