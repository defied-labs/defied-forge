import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/auth/reset-password-form", () => ({ ResetPasswordForm: () => null }));

type Page = (props: { searchParams: Promise<Record<string, string>> }) => Promise<{ props: { token?: string } }>;

describe("the generated reset page", () => {
  it("hands the link's token to the form", async () => {
    const path = "../templates/auth-better-auth/src/app/(auth)/reset-password/page.tsx";
    const { default: ResetPasswordPage } = (await import(path)) as { default: Page };
    const element = await ResetPasswordPage({ searchParams: Promise.resolve({ token: "abc" }) });
    expect(element.props.token).toBe("abc");
  });
});
