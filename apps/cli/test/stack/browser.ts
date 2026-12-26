import { type Browser, chromium, type Page } from "playwright-core";
import { it } from "vitest";
import { authIt, MINUTES } from "./stack.js";

/**
 * The auth pages in a real browser: what they do after a click exists only in client code, which fetch never runs.
 * Uses the Chrome or Edge already installed (GitHub's runners have Chrome); playwright-core downloads nothing.
 * The matrix sets FORGE_SKIP_BROWSER=1: the pages change only with the UI library, and CI's two builds have both.
 */
export const SKIP_BROWSER = process.env.FORGE_SKIP_BROWSER === "1";

/** An auth test (authIt) that needs the browser. */
export function browserIt(name: string, fn: () => Promise<void>) {
  return SKIP_BROWSER ? it.skip(name, fn) : authIt(name, fn, 3 * MINUTES);
}

async function launch(): Promise<Browser> {
  const failures: string[] = [];
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await chromium.launch({ channel });
    } catch (error) {
      failures.push(`${channel}: ${(error as Error).message.split("\n")[0]}`);
    }
  }
  throw new Error(`No browser. Install Chrome, or set FORGE_SKIP_BROWSER=1 to skip.\n${failures.join("\n")}`);
}

/** A page whose requests come from `ip` (the local .env names x-forwarded-for), and the errors its console shows. */
export async function withPage(ip: string, use: (page: Page, errors: string[]) => Promise<void>): Promise<void> {
  const browser = await launch();
  try {
    const page = await (await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": ip } })).newPage();
    page.setDefaultTimeout(20_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    // Failed requests are logged too: the tests cause some on purpose (401, 403, 429), and no icon ships (404).
    page.on("console", (message) => {
      if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) {
        errors.push(message.text());
      }
    });
    await use(page, errors);
  } finally {
    await browser.close();
  }
}

/** Fills the form's fields by name and submits it with Enter. */
export async function submit(page: Page, fields: Readonly<Record<string, string>>): Promise<void> {
  for (const [name, value] of Object.entries(fields)) await page.locator(`input[name="${name}"]`).fill(value);
  await page.keyboard.press("Enter");
}

/** What has the keyboard focus: a field's name, or the element's text. */
export const focused = (page: Page): Promise<string> =>
  page.evaluate<string>(
    "document.activeElement?.getAttribute('name') ?? document.activeElement?.textContent?.trim() ?? ''",
  );
