import { randomBytes } from "node:crypto";
import { expect } from "vitest";
import { browserIt, focused, submit, withPage } from "./browser.js";
import { base, emailsTo, resetLink, verificationLink } from "./servers.js";
import { PASSWORD } from "./stack.js";

const newEmail = () => `forge-${randomBytes(4).toString("hex")}@example.com`;

/** The sign-up, verification and password reset pages, clicked through in a real browser. */
export function authBrowserTests(): void {
  browserIt(
    "in a browser: sign-up says to check the inbox, a refused sign-in sends a new link, the link signs in",
    async () => {
      const email = newEmail();
      await withPage("198.18.9.1", async (page, errors) => {
        const heading = (name: string) => page.getByRole("heading", { name });
        const newLink = page.getByRole("button", { name: "Send a new link" });
        await page.goto(`${base}/sign-up`, { waitUntil: "networkidle" });
        await submit(page, { name: "Forge", email, password: PASSWORD });
        await heading("Check your inbox").waitFor();
        await page.locator("main").getByText(email).waitFor();
        expect(await focused(page)).toBe("Check your inbox");
        // Whoever signs up over someone else's unverified account must not be able to have its link sent.
        expect(await newLink.count()).toBe(0);
        await page.getByRole("button", { name: "Use another email" }).click();
        expect(await focused(page)).toBe("email");
        expect(await page.locator('input[name="email"]').inputValue()).toBe(email);

        await page.goto(`${base}/sign-in?verified=1&error=TOKEN_EXPIRED`, { waitUntil: "networkidle" });
        await page.getByText("That link has expired").waitFor();
        await submit(page, { email, password: PASSWORD });
        await heading("Verify your email").waitFor();
        expect(await focused(page)).toBe("Verify your email");
        const link = await verificationLink(email);
        const sent = emailsTo(email);
        const top = (await newLink.boundingBox())?.y;
        await newLink.dblclick();
        await page.getByText("Request received").waitFor();
        expect((await newLink.boundingBox())?.y).toBe(top);
        await expect.poll(() => emailsTo(email), { timeout: 10_000 }).toBe(sent + 1);
        await page.route("**/send-verification-email", (route) => route.fulfill({ status: 429, json: {} }));
        await newLink.click();
        await page.getByText("Too many links requested").waitFor();
        await page.getByRole("button", { name: "Back to sign in" }).click();
        expect(await focused(page)).toBe("email");
        expect(await page.getByText("That link has expired").count()).toBe(0);
        expect(emailsTo(email)).toBe(sent + 1); // one email for the double click

        await page.goto(link, { waitUntil: "networkidle" });
        await page.getByText("Your email is verified").waitFor();
        await submit(page, { email, password: PASSWORD });
        await page.getByText("Signed in as").waitFor();
        expect(errors).toEqual([]);
      });
    },
  );

  // The account was registered by someone else with the owner's address: a reset hands it to the owner, verified.
  browserIt("in a browser: a forgotten password is replaced from the emailed link, once, and signs in", async () => {
    const email = newEmail();
    await withPage("198.18.9.2", async (page, errors) => {
      await page.goto(`${base}/sign-up`, { waitUntil: "networkidle" });
      await submit(page, { name: "Someone else", email, password: "someone else's password" });
      await page.getByRole("heading", { name: "Check your inbox" }).waitFor();

      await page.getByRole("link", { name: "Sign in" }).click();
      await page.getByRole("link", { name: "Forgot your password?" }).click();
      await page.waitForURL("**/forgot-password");
      await submit(page, { email });
      await page.getByText("we sent it a link to choose a new password").waitFor();
      expect(await focused(page)).toBe("Check your inbox");

      const link = await resetLink(email);
      await page.goto(link, { waitUntil: "networkidle" });
      expect(page.url()).toMatch(/\/reset-password\?token=/);
      await submit(page, { password: PASSWORD });
      await page.waitForURL("**/sign-in?reset=1");
      await page.getByText("Your password is changed").waitFor();
      await submit(page, { email, password: PASSWORD });
      await page.getByText("Signed in as").waitFor();

      await page.goto(link, { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: "This link can't be used" }).waitFor();
      await page.getByRole("link", { name: "Get a new link" }).click();
      await page.waitForURL("**/forgot-password");
      expect(errors).toEqual([]);
    });
  });
}
