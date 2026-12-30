/** Stands in for `next/server` (vitest.config.ts): this package has no Next. */
const running = new Set<Promise<unknown>>();

/** Next runs it once the response is sent; here right away, so a test can wait for it with settled(). */
export function after(task: () => unknown): void {
  const run = Promise.resolve()
    .then(task)
    .finally(() => running.delete(run));
  running.add(run);
}

/** Resolves once everything handed to after() has run, including what that work handed over in turn. */
export async function settled(): Promise<void> {
  while (running.size > 0) await Promise.all(running);
}
