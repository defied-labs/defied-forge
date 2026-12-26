import { describe, expect, it, vi } from "vitest";
import { passwordResetEmail } from "./password-reset-email";
import {
  consoleSender,
  type Email,
  emailEnvProblems,
  emailNotice,
  emailSender,
  resendSender,
  sendEmail,
} from "./send-email";
import { verificationEmail } from "./verification-email";

// How this app sends email (docs/adr in the Defied Forge repo): Resend when RESEND_API_KEY is set, otherwise the
// server log. Keep these passing when you change send-email.ts or add a sender.

const EMAIL: Email = { to: "ada@example.com", subject: "Hello", html: "<p>Hi</p>", text: "Hi" };
const LINK = "http://localhost:3000/api/auth/verify-email?token=abc.def&callbackURL=%2F";

describe("consoleSender", () => {
  it("prints the whole message, so a link in it can be followed from the log", async () => {
    const lines: string[] = [];
    await consoleSender((line) => lines.push(line))(verificationEmail("ada@example.com", LINK));
    const printed = lines.join("\n");
    expect(printed).toContain("ada@example.com");
    expect(printed).toContain(LINK);
  });
});

describe("resendSender", () => {
  it("posts the message to Resend with the key, the sender and a timeout", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('{"id":"1"}', { status: 200 }));
    await resendSender({ apiKey: "re_test", from: "App <hello@app.example.com>" }, fetcher)(EMAIL);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer re_test");
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual({
      from: "App <hello@app.example.com>",
      to: ["ada@example.com"],
      subject: "Hello",
      html: "<p>Hi</p>",
      text: "Hi",
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("fails on an error status, naming the status but not the response body", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response("secret detail", { status: 422 }));
    const send = resendSender({ apiKey: "re_test", from: "hello@app.example.com" }, fetcher);
    await expect(send(EMAIL)).rejects.toThrow(/422/);
    await expect(send(EMAIL)).rejects.not.toThrow(/secret detail/);
  });
});

describe("emailSender", () => {
  it("uses Resend when RESEND_API_KEY is set, the log otherwise", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
    await emailSender({ RESEND_API_KEY: "re_test", EMAIL_FROM: "hello@app.example.com" }, fetcher)(EMAIL);
    expect(fetcher).toHaveBeenCalledTimes(1);

    const lines: string[] = [];
    await emailSender({ RESEND_API_KEY: "  " }, fetcher, (line) => lines.push(line))(EMAIL);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(lines.join("\n")).toContain("ada@example.com");
  });
});

describe("sendEmail", () => {
  it("never throws: a failed send is logged without the message's text", async () => {
    const errors: string[] = [];
    const failing = async () => {
      throw new Error("connection refused");
    };
    await expect(
      sendEmail(verificationEmail("ada@example.com", LINK), failing, (line) => errors.push(line)),
    ).resolves.toBeUndefined();
    expect(errors.join("\n")).toContain("connection refused");
    expect(errors.join("\n")).not.toContain("token=");
  });
});

describe("verificationEmail", () => {
  it("links to the URL in both parts, escaped in the HTML", () => {
    const url = 'https://app.example.com/api/auth/verify-email?token=a&callbackURL=%2F"><script>';
    const email = verificationEmail("ada@example.com", url);
    expect(email.to).toBe("ada@example.com");
    expect(email.text).toContain(url);
    expect(email.html).toContain("token=a&amp;callbackURL=%2F&quot;&gt;&lt;script&gt;");
    expect(email.html).not.toContain("<script>");
  });
});

describe("passwordResetEmail", () => {
  it("links to the URL, escaped in the HTML, and says what to do if you didn't ask", () => {
    const url = 'https://app.example.com/api/auth/reset-password/abc?callbackURL=%2F"><script>';
    const email = passwordResetEmail("ada@example.com", url);
    expect(email.text).toContain(url);
    expect(email.text).toContain("If you didn't ask for it");
    expect(email.html).toContain("callbackURL=%2F&quot;&gt;&lt;script&gt;");
    expect(email.html).not.toContain("<script>");
  });
});

describe("emailEnvProblems", () => {
  it("accepts no Resend key (the log is used) and a key with a sender", () => {
    expect(emailEnvProblems({})).toEqual([]);
    expect(emailEnvProblems({ RESEND_API_KEY: "re_x", EMAIL_FROM: "hello@app.example.com" })).toEqual([]);
    expect(emailEnvProblems({ RESEND_API_KEY: "re_x", EMAIL_FROM: "App <hello@app.example.com>" })).toEqual([]);
  });

  it.each([
    ["missing", undefined],
    ["blank", "  "],
    ["not an address", "hello"],
    ["two addresses", "a@x.com, b@x.com"],
    ["a line break (a header injection)", "hello@app.example.com\nBcc: everyone@example.com"],
  ])("refuses a Resend key with EMAIL_FROM %s", (_case, from) => {
    expect(emailEnvProblems({ RESEND_API_KEY: "re_x", EMAIL_FROM: from })).toEqual([
      expect.stringContaining("EMAIL_FROM"),
    ]);
  });
});

describe("emailNotice", () => {
  it("warns in production when emails only go to the log, since whoever reads it can use the links", () => {
    expect(emailNotice({}, true)).toMatch(/RESEND_API_KEY/);
    expect(emailNotice({ RESEND_API_KEY: "re_x", EMAIL_FROM: "hello@app.example.com" }, true)).toBeUndefined();
  });

  it("says where emails go in development", () => {
    expect(emailNotice({}, false)).toMatch(/log/);
    expect(emailNotice({ RESEND_API_KEY: "re_x", EMAIL_FROM: "hello@app.example.com" }, false)).toBeUndefined();
  });
});
