// @vitest-environment jsdom
/// <reference lib="dom" />
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { createElement, type FormEvent, type Ref, type RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visited } from "./auth-harness/next-navigation.ts";

/**
 * The generated form hooks (src/components/auth/use-*.ts), shared by every UI library, rendered with the project's own
 * Better Auth client: only the network is stubbed. The busy button stays focusable instead of `disabled`, so nothing
 * but these hooks stops a double click or a second Enter from sending the request twice.
 */
type Submit = (event: FormEvent<HTMLFormElement>) => Promise<void>;
type Pending = { email: string; reason: string } | null;
type FormState = {
  error: string | null;
  busy: unknown;
  pendingEmail: Pending;
  lastEmail: string | null;
  emailField: RefObject<HTMLInputElement | null>;
  startOver: () => void;
  onSubmit: Submit;
};
type AuthForm = FormState & { onSocial: (provider: "github" | "google") => Promise<void> };
type ResetForm = { error: string | null; busy: boolean; linkFailed: boolean; onSubmit: Submit };
type Inbox = { canResend: boolean; sending: boolean; message: string | null; failed: boolean; resend: () => void };

type Sent = { path: string; body: Record<string, unknown>; headers: Headers };
const sent: Sent[] = [];
let answers: ((response: Response | Error) => void)[] = [];

// Every request waits until the test answers it. Before the imports: Better Auth's client keeps the fetch it finds.
vi.stubGlobal("fetch", (input: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(input instanceof Request ? input.url : input, "http://localhost:3000");
  // The session the client reads on its own is no form's request.
  if (url.pathname.endsWith("/get-session")) return Promise.resolve(Response.json(null));
  sent.push({
    path: url.pathname.replace("/api/auth/", ""),
    body: JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>,
    headers: new Headers(init.headers),
  });
  return new Promise<Response>((resolve, reject) => {
    answers.push((response) => (response instanceof Error ? reject(response) : resolve(response)));
  });
});

// The harness's project is written at run time: no types to import.
const load = async <T>(name: string) => (await import(`../tmp/auth-harness/src/components/auth/${name}.ts`)) as T;
const { useAuthForm } = await load<{ useAuthForm: (mode: string, token?: string) => AuthForm }>("use-auth-form");
const { useForgotPassword } = await load<{ useForgotPassword: () => FormState }>("use-forgot-password");
const { useResetPassword } = await load<{ useResetPassword: (token?: string) => ResetForm }>("use-reset-password");
const { useSignOut } = await load<{
  useSignOut: (onError: (message: string) => void) => { pending: boolean; signOut: () => Promise<void> };
}>("use-sign-out");
const { usePanelHeading } = await load<{ usePanelHeading: () => Ref<HTMLHeadingElement> }>("use-panel-heading");
const { useInboxPanel } = await load<{ useInboxPanel: (pending: Pending) => Inbox }>("use-inbox-panel");

beforeEach(() => {
  sent.length = 0;
  answers = [];
  visited.length = 0;
});
afterEach(cleanup);

/** Does `step` and lets what it starts reach the network, or React: the client takes a few turns of the event loop. */
const run = (step: () => unknown) =>
  act(async () => {
    void step();
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
/** Answers the oldest waiting request. */
const answer = (response: Response | Error) => run(() => answers.shift()?.(response));
const ok = (body: object = {}) => Response.json(body);
const refused = (code: string, status = 400) => Response.json({ code, message: `${code} message` }, { status });

/** The panel that takes the form's place: its heading, as auth-panel.tsx draws it. */
function Panel() {
  return createElement("h1", { ref: usePanelHeading(), tabIndex: -1 }, "Check your inbox");
}

type AnyForm = { onSubmit: Submit } & Partial<FormState>;
type FormProps = Readonly<{ hook: () => AnyForm; seen: (state: AnyForm) => void }>;

/** `hook` in a form with the fields the pages have, or the panel in its place. */
function Form({ hook, seen }: FormProps) {
  const state = hook();
  seen(state);
  if (state.pendingEmail) return createElement(Panel);
  const field = (name: string, defaultValue: string, ref?: Ref<HTMLInputElement>) =>
    createElement("input", { key: name, name, defaultValue, ref, "aria-label": name });
  return createElement("form", { "aria-label": "form", onSubmit: state.onSubmit }, [
    field("name", "Ann"),
    field("email", state.lastEmail ?? "ann@example.com", state.emailField),
    field("password", "long password 1"),
  ]);
}

/** Renders that form; `current` is what the hook returned last. */
function renderForm<T extends AnyForm>(hook: () => T) {
  const result = { current: undefined as unknown as T };
  const seen = (state: AnyForm) => {
    result.current = state as T;
  };
  render(createElement(Form, { hook, seen }));
  return result;
}
/** Submits the form; every time, or the browser would also send it itself and leave the page. */
const submit = () => run(() => expect(fireEvent.submit(screen.getByRole("form"))).toBe(false));

describe("a second submit while the first one is running sends nothing", () => {
  const FORMS = [
    ["sign-in", () => useAuthForm("sign-in"), "sign-in/email"],
    ["sign-up", () => useAuthForm("sign-up"), "sign-up/email"],
    ["forgot password", () => useForgotPassword(), "request-password-reset"],
    ["reset password", () => useResetPassword("token"), "reset-password"],
  ] as const;

  it.each(FORMS)("%s; once refused, the form can be sent again", async (_name, hook, path) => {
    const form = renderForm(hook as () => FormState);
    await submit();
    expect(form.current.busy).toBeTruthy();
    await submit();
    expect(sent.map((request) => request.path)).toEqual([path]);
    await answer(refused("NOPE"));
    expect(form.current.error).toBe("NOPE message");
    expect(form.current.busy).toBeFalsy();
    await submit();
    expect(sent).toHaveLength(2);
    expect(form.current.error).toBeNull();
    // The request never reached the server: said, and the form is usable again.
    await answer(new TypeError("fetch failed"));
    expect(form.current.error).toMatch(/Couldn't reach the server/);
    await submit();
    expect(sent).toHaveLength(3);
  });

  it("two submits in the same moment, before React draws anything", async () => {
    renderForm(() => useAuthForm("sign-in"));
    await run(() => {
      fireEvent.submit(screen.getByRole("form"));
      fireEvent.submit(screen.getByRole("form"));
    });
    expect(sent).toHaveLength(1);
  });

  it("a provider's button and the form share one request, whichever starts", async () => {
    const form = renderForm(() => useAuthForm("sign-in"));
    await run(() => form.current.onSocial("github"));
    await run(() => form.current.onSocial("github"));
    await submit();
    expect(sent.map(({ path, body }) => [path, body.provider, body.callbackURL])).toEqual([
      ["sign-in/social", "github", "/"],
    ]);
    expect(form.current.busy).toBe("github");
    await answer(refused("NOPE"));
    await submit();
    await run(() => form.current.onSocial("google"));
    expect(sent.map((request) => request.path)).toEqual(["sign-in/social", "sign-in/email"]);
  });

  it("signed in, or leaving for the provider: still busy while the page goes away", async () => {
    const form = renderForm(() => useAuthForm("sign-in"));
    await submit();
    await answer(ok({ user: {} }));
    expect(visited).toEqual(["push /", "refresh"]);
    await submit();
    expect(sent).toHaveLength(1);
    expect(form.current.busy).toBe("email");
    cleanup();
    const other = renderForm(() => useAuthForm("sign-in"));
    await run(() => other.current.onSocial("github"));
    await answer(ok({ url: "" }));
    await submit();
    expect(sent.map((request) => request.path)).toEqual(["sign-in/email", "sign-in/social"]);
  });

  it("sign-out: once, then the page is read again; a refusal is reported and can be retried", async () => {
    const problems: string[] = [];
    const { result: button } = renderHook(() => useSignOut((message) => problems.push(message)));
    await run(() => button.current.signOut());
    await run(() => button.current.signOut());
    expect(sent.map((request) => request.path)).toEqual(["sign-out"]);
    await answer(refused("NOPE"));
    expect([problems, visited]).toEqual([["NOPE message"], []]);
    await run(() => button.current.signOut());
    await answer(new TypeError("fetch failed"));
    expect(problems[1]).toMatch(/Couldn't reach the server/);
    await run(() => button.current.signOut());
    await answer(ok({ success: true }));
    expect([visited, button.current.pending]).toEqual([["refresh"], false]);
  });

  it("a new verification link: one per click, then what happened", async () => {
    const { result: panel } = renderHook(() => useInboxPanel({ email: "ann@example.com", reason: "unverified" }));
    await run(() => panel.current.resend());
    await run(() => panel.current.resend());
    expect(sent.map(({ path, body }) => [path, body.email])).toEqual([["send-verification-email", "ann@example.com"]]);
    expect(panel.current.sending).toBe(true);
    await answer(Response.json({}, { status: 429 }));
    expect(panel.current).toMatchObject({ sending: false, failed: true, message: expect.stringMatching(/Too many/) });
    await run(() => panel.current.resend());
    await answer(ok({ status: true }));
    expect(panel.current).toMatchObject({ failed: false, message: expect.stringMatching(/Request received/) });
    await run(() => panel.current.resend());
    await answer(new TypeError("fetch failed"));
    expect(panel.current).toMatchObject({ failed: true, message: expect.stringMatching(/Couldn't reach the server/) });
  });
});

describe("where each form leads", () => {
  it("signed up: the inbox panel, without a new link to ask for", async () => {
    const form = renderForm(() => useAuthForm("sign-up"));
    await submit();
    expect(sent[0]?.body).toMatchObject({ name: "Ann", email: "ann@example.com", password: "long password 1" });
    await answer(ok({ token: null }));
    const pending = form.current.pendingEmail;
    expect(pending).toEqual({ email: "ann@example.com", reason: "signed-up" });
    expect(renderHook(() => useInboxPanel(pending)).result.current.canResend).toBe(false);
  });

  it("the panel takes the focus the form's button had, and gives it back to the email field", async () => {
    const form = renderForm(() => useAuthForm("sign-up"));
    expect(document.activeElement).toBe(document.body);
    // Twice: the second time too, the way back leads to the field.
    for (let round = 0; round < 2; round++) {
      await submit();
      await answer(ok({ token: null }));
      expect(document.activeElement).toBe(screen.getByRole("heading"));
      act(() => form.current.startOver());
      expect(form.current).toMatchObject({ pendingEmail: null, lastEmail: "ann@example.com" });
      expect(document.activeElement).toBe(screen.getByLabelText("email"));
    }
  });

  it("refused as unverified: the inbox panel, with a new link to ask for", async () => {
    const form = renderForm(() => useAuthForm("sign-in"));
    await submit();
    await answer(refused("EMAIL_NOT_VERIFIED", 403));
    const pending = form.current.pendingEmail;
    expect(pending).toEqual({ email: "ann@example.com", reason: "unverified" });
    expect(renderHook(() => useInboxPanel(pending)).result.current.canResend).toBe(true);
  });

  it("from an emailed link, the sign-in carries its token", async () => {
    renderForm(() => useAuthForm("sign-in", "the-token"));
    await submit();
    expect(sent[0]?.headers.get("x-verification-token")).toBe("the-token");
  });

  it("a forgotten password: a link to the reset page, and the same answer for every address", async () => {
    const form = renderForm(() => useForgotPassword());
    await submit();
    expect(sent[0]?.body).toEqual({ email: "ann@example.com" });
    await answer(ok({ status: true }));
    expect(form.current.pendingEmail).toEqual({ email: "ann@example.com", reason: "password-reset" });
  });

  it("a new password: to the sign-in page, with no way back to the used link", async () => {
    const form = renderForm(() => useResetPassword("token"));
    await submit();
    expect(sent[0]?.body).toEqual({ newPassword: "long password 1", token: "token" });
    await answer(ok({ status: true }));
    expect(visited).toEqual(["replace /sign-in?reset=1"]);
    await submit();
    expect(sent).toHaveLength(1);
    expect(form.current.linkFailed).toBe(false);
  });

  // Opened in time, submitted too late: another tab used the link, it expired, or the account is gone.
  it.each(["INVALID_TOKEN", "USER_NOT_FOUND"])("a reset link spent meanwhile (%s): the page says so", async (code) => {
    const form = renderForm(() => useResetPassword("token"));
    expect(form.current.linkFailed).toBe(false);
    await submit();
    await answer(refused(code));
    expect(form.current).toMatchObject({ linkFailed: true, error: null });
  });

  it("no token at all: the link failed before anything is sent", () => {
    expect(renderForm(() => useResetPassword(undefined)).current.linkFailed).toBe(true);
  });
});

describe("what a refused request says", () => {
  it("too many reset links: wait", async () => {
    const form = renderForm(() => useForgotPassword());
    await submit();
    await answer(Response.json({ message: "Too many requests." }, { status: 429 }));
    expect(form.current.error).toBe("Too many links requested. Wait a few minutes, then try again.");
  });

  it.each([
    ["EMAIL_ALREADY_VERIFIED", /already verified/],
    ["EMAIL_MISMATCH", /another account/],
  ])("a new link refused with %s: what to do", async (code, message) => {
    const { result: panel } = renderHook(() => useInboxPanel({ email: "ann@example.com", reason: "unverified" }));
    await run(() => panel.current.resend());
    await answer(refused(code));
    expect(panel.current.message).toMatch(message);
  });
});
