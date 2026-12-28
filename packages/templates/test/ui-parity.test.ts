import type { Files } from "@defied-forge/generator";
import { UI_LIBRARIES, type UiLibrary } from "@defied-forge/stack-config";
import { describe, expect, it } from "vitest";
import { TEMPLATE_FILES } from "../src/generated/files";
import { UI_GENERATED_PATHS, UI_LAYERS } from "../src/ui";

/** Paths any library's CLI owns: they legitimately differ (prism.json vs components.json, component files...). */
const CLI_OWNED = [...new Set(Object.values(UI_GENERATED_PATHS).flat())];
const under = (path: string, owned: string) => path === owned || path.startsWith(`${owned}/`);
const isCliOwned = (path: string) => CLI_OWNED.some((owned) => under(path, owned));

function handWritten(files: Files): string[] {
  return Object.keys(files)
    .filter((path) => !isCliOwned(path))
    .sort();
}

/** Names a file exports (declarations and `export { a, b as c }` lists), sorted: what shared modules rely on. */
function exportsOf(source: string): string[] {
  const declared = [
    ...source.matchAll(/^export (?:default )?(?:async )?(?:function|const|let|class|type|interface|enum) (\w+)/gm),
  ].map((match) => match[1] ?? "");
  const listed = [...source.matchAll(/^export (?:type )?\{([^}]*)\}/gm)].flatMap((match) =>
    (match[1] ?? "")
      .split(",")
      .map(
        (item) =>
          item
            .trim()
            .split(/\s+as\s+/)
            .at(-1) ?? "",
      )
      .filter(Boolean),
  );
  return [...declared, ...listed].sort();
}

const slotsOf = (source: string) => [...source.matchAll(/forge:slot ([\w-]+)/g)].map((match) => match[1]).sort();

const [reference, ...others] = UI_LIBRARIES;

describe("exportsOf", () => {
  it("sees declarations and export lists, renamed or not", () => {
    const source = "export function A() {}\nexport class B {}\nexport interface C {}\nexport { D, E as F }\n";
    expect(exportsOf(source)).toEqual(["A", "B", "C", "D", "F"]);
  });
});

describe.each(["app", "auth", "api"] as const)("UI layer %s", (layer) => {
  const base = UI_LAYERS[reference][layer];

  it.each(others)(`%s ships the same hand-written files as ${reference}, with the same exports and slots`, (ui) => {
    const files = UI_LAYERS[ui][layer];
    expect(handWritten(files)).toEqual(handWritten(base));
    for (const path of handWritten(base)) {
      expect(exportsOf(files[path] ?? ""), path).toEqual(exportsOf(base[path] ?? ""));
      expect(slotsOf(files[path] ?? ""), path).toEqual(slotsOf(base[path] ?? ""));
    }
  });

  it.each(UI_LIBRARIES)("%s exports something from every hand-written file (the check above is not vacuous)", (ui) => {
    const files = UI_LAYERS[ui][layer];
    expect(handWritten(files).length).toBeGreaterThan(0);
    for (const path of handWritten(files).filter((file) => /\.tsx?$/.test(file))) {
      expect(exportsOf(files[path] ?? "").length, path).toBeGreaterThan(0);
    }
  });

  it.each(UI_LIBRARIES)(
    "%s hides only paths that its own CLI writes, or that every library ships (the merged list hides nothing else)",
    (ui) => {
      const files = Object.keys(UI_LAYERS[ui][layer]);
      const hidden = files.filter(isCliOwned);
      const notOwn = hidden.filter((path) => !UI_GENERATED_PATHS[ui].some((owned) => under(path, owned)));
      for (const path of notOwn) {
        for (const other of UI_LIBRARIES)
          expect(Object.keys(UI_LAYERS[other][layer]), `${ui}: ${path}`).toContain(path);
      }
    },
  );
});

describe("auth form", () => {
  const hook = TEMPLATE_FILES["auth-better-auth"]["src/components/auth/use-auth-form.ts"] ?? "";
  const returned =
    /return \{ ([^}]+) \};\s*\}\s*$/
      .exec(hook)?.[1]
      ?.split(",")
      .map((name) => name.trim()) ?? [];

  it("the hook returns what the forms draw", () => {
    expect(returned).toEqual([
      "copy: COPY[mode]",
      "error",
      "busy",
      "pendingEmail",
      "lastEmail",
      "emailField",
      "startOver",
      "onSocial",
      "onSubmit",
    ]);
  });

  it.each(UI_LIBRARIES)("%s draws every value the hook returns, and a button per OAuth provider", (ui) => {
    const form = UI_LAYERS[ui].auth["src/components/auth/auth-form.tsx"] ?? "";
    const names = returned.map((name) => name.split(":")[0] ?? "");
    expect(names).toContain("pendingEmail");
    for (const name of names) {
      expect(form, name).toMatch(new RegExp(`\\b${name}\\b[\\s\\S]*\\b${name}\\b`)); // destructured, then used
    }
    expect(form).toContain("providers.map((provider)");
    expect(form).toContain("onSocial(provider)");
    expect(form).toContain("Continue with {PROVIDER_LABELS[provider]}");
  });

  // The button that started a request says so (aria-busy + a spinner) and stays focusable: `disabled` would drop
  // keyboard focus to <body>. The other buttons are disabled (focus isn't on them; Enter can't submit during a
  // redirect). Prism's Button does busy + focusable for `loading`; shadcn's (CLI-owned) gets it by hand.
  /** The `disabled` prop, not `aria-disabled` (`\b` would match after its `-`). */
  const DISABLED = /(?<![\w-])disabled=/g;
  const busyMarkers = (ui: UiLibrary, when: string): readonly string[] =>
    ui === "prism"
      ? [`loading={${when}}`]
      : [`aria-busy={${when} || undefined}`, `aria-disabled={${when} || undefined}`, "<LoaderCircleIcon"];
  const FORM_BUTTONS = [
    { name: "submit", pattern: /<Button(?=[^>]*type="submit")[\s\S]*?<\/Button>/, key: '"email"' },
    // Up to its own </Button>: its props contain `=>`, so a `[^>]*` lookahead would stop early.
    {
      name: "OAuth provider",
      pattern: /<Button\b(?:(?!<\/Button>)[\s\S])*?onSocial\(provider\)[\s\S]*?<\/Button>/,
      key: "provider",
    },
  ];

  it.each(UI_LIBRARIES)("%s: the busy form button stays focusable, the others are disabled", (ui) => {
    const form = UI_LAYERS[ui].auth["src/components/auth/auth-form.tsx"] ?? "";
    for (const { name, pattern, key } of FORM_BUTTONS) {
      const button = pattern.exec(form)?.[0] ?? "";
      expect(button, name).not.toBe("");
      for (const marker of busyMarkers(ui, `busy === ${key}`)) expect(button, name).toContain(marker);
      expect(button, name).toContain(`disabled={busy !== null && busy !== ${key}}`);
      expect(button.match(DISABLED), name).toHaveLength(1);
    }
  });

  // Without these a sign-up looks like nothing happened: the server signs no one in before the email is verified.
  it.each(UI_LIBRARIES)("%s: a pending verification replaces the form with the panel, with a way back", (ui) => {
    const form = UI_LAYERS[ui].auth["src/components/auth/auth-form.tsx"] ?? "";
    expect(form).toMatch(
      /if \(pendingEmail\) \{?\s*return <InboxPanel pending=\{pendingEmail\} onBack=\{startOver\} \/>;/,
    );
    // Not once a sign-in was tried from the page: "expired" would come back after a new link was sent.
    expect(form).toMatch(
      /\{notice && lastEmail === null \? \(\s*<CardContent[^>]*>\s*<AuthNotice notice=\{notice\} \/>/,
    );
    expect(form).toMatch(/<Input[^>]*ref=\{emailField\}[^>]*name="email"[^>]*defaultValue=\{lastEmail \?\? ""\}/);
  });

  it.each(UI_LIBRARIES)("%s: the panel draws every value its hook returns, and announces what a resend did", (ui) => {
    const hook = TEMPLATE_FILES["auth-better-auth"]["src/components/auth/use-inbox-panel.ts"] ?? "";
    const code = hook.replace(/^\s*\/\/.*$/gm, ""); // comments have commas too
    const values = (/return \{([^}]+)\};\s*\}\s*$/.exec(code)?.[1] ?? "")
      .split(",")
      .map((name) => name.split(":")[0]?.trim() ?? "")
      .filter(Boolean);
    expect(values).toEqual(["copy", "canResend", "sending", "message", "failed", "resend"]);
    const panel = UI_LAYERS[ui].auth["src/components/auth/inbox-panel.tsx"] ?? "";
    for (const name of values) expect(panel, name).toMatch(new RegExp(`\\b${name}\\b[\\s\\S]*\\b${name}\\b`));
    expect(panel).toMatch(/\{copy\.before\} <strong[^>]*>\{pending\.email\}<\/strong>\s*\{copy\.after\}/);
    expect(panel).toMatch(/<button type="button" onClick=\{onBack\}[^>]*>\s*\{copy\.back\}/);
    const notice = UI_LAYERS[ui].auth["src/components/auth/auth-notice.tsx"] ?? "";
    expect(notice).toContain('notice !== "link-failed"');
    expect(notice).toContain("{SIGN_IN_NOTICE[notice]}");
    // The form's submit button is gone: focus goes to the panel's heading, or keyboard users start from the top.
    const shell = UI_LAYERS[ui].auth["src/components/auth/auth-panel.tsx"] ?? "";
    expect(shell).toContain("const heading = usePanelHeading();");
    expect(shell).toMatch(/ref=\{heading\}[^>]*tabIndex=\{-1\}/);
    // Rendered before it has text: a live region added together with its text isn't announced.
    expect(panel).toMatch(/<p\s+aria-live="polite"/);
    const button = /<Button\b(?:(?!<\/Button>)[\s\S])*?onClick=\{resend\}[\s\S]*?<\/Button>/.exec(panel)?.[0] ?? "";
    for (const marker of busyMarkers(ui, "sending")) expect(button).toContain(marker);
    expect(button.match(DISABLED)).toBeNull();
  });

  const authFile = (name: string) => TEMPLATE_FILES["auth-better-auth"][`src/components/auth/${name}` as never] ?? "";

  // Someone else may have signed up with this address first, unverified, with their own password: a link sent from the
  // sign-up panel is no use to its owner without that password. Only a proven password gets a new one.
  it("a new link is offered only after a sign-in with the right password, never after a sign-up", () => {
    expect(authFile("use-inbox-panel.ts")).toContain('canResend: reason === "unverified",');
    for (const ui of UI_LIBRARIES) {
      const panel = UI_LAYERS[ui].auth["src/components/auth/inbox-panel.tsx"] ?? "";
      const [before = "", offered = ""] = panel.split("{canResend ? (");
      expect(before, ui).not.toContain("<Button");
      expect(offered.slice(0, offered.indexOf(") : null}\n          <p className")), ui).toContain("onClick={resend}");
      expect(panel.match(/\{resend\}/g), ui).toHaveLength(1);
    }
  });

  it("the form's hook opens the panel after a sign-up and after a sign-in refused as unverified", () => {
    const hook = authFile("use-auth-form.ts");
    expect(hook).toMatch(/if \(!failure && mode === "sign-up"\) \{\s*waitFor\(\{ email, reason: "signed-up" \}\);/);
    expect(hook).toMatch(/failure\.code === "EMAIL_NOT_VERIFIED"\) \{\s*waitFor\(\{ email, reason: "unverified" \}\);/);
  });

  it("opening the panel keeps the email; going back closes it and focuses the email field", () => {
    const hook = authFile("use-pending-email.ts");
    const body = (name: string) => new RegExp(`const ${name} = [\\s\\S]*?\\n  \\};`).exec(hook)?.[0] ?? "";
    expect(body("waitFor")).toContain("setPendingEmail(pending);");
    expect(body("waitFor")).toContain("setLastEmail(pending.email);");
    expect(body("waitFor")).toContain("setReturning(false);");
    expect(body("startOver")).toContain("setPendingEmail(null);");
    expect(body("startOver")).toContain("setReturning(true);");
    expect(hook).toMatch(/if \(returning\) emailField\.current\?\.focus\(\);\s*\}, \[returning\]\);/);
  });

  it("the panel's hook focuses the heading and resends to the pending email, showing what went wrong", () => {
    const panel = authFile("use-inbox-panel.ts");
    expect(authFile("use-panel-heading.ts")).toMatch(
      /useEffect\(\(\) => \{\s*heading\.current\?\.focus\(\);\s*\}, \[\]\);/,
    );
    expect(panel).toContain("resend: () => resend(email),");
    expect(panel).toContain('message: status === "sent" ? REQUESTED : error,');
    expect(panel).toContain('failed: status === "error",');
    const resend = authFile("use-resend-verification.ts");
    expect(resend).toContain("authClient.sendVerificationEmail({ email })");
    expect(resend).toMatch(
      /if \(!failure\) \{\s*setStatus\("sent"\);\s*\} else \{\s*setStatus\("error"\);\s*setError\(/,
    );
    expect(resend).toMatch(/\} catch \{\s*setStatus\("error"\);\s*setError\(/);
  });

  // apps/cli/test/stack/auth-browser.ts clicks through these pages; this keeps both libraries' markup in step.
  it.each(UI_LIBRARIES)(
    "%s: the password pages keep their button focusable and post, and sign-in links to them",
    (ui) => {
      const file = (name: string) => UI_LAYERS[ui].auth[`src/components/auth/${name}` as never] ?? "";
      for (const name of ["forgot-password-form.tsx", "reset-password-form.tsx"]) {
        const form = file(name);
        expect(form, name).toMatch(/<form method="post" onSubmit=\{onSubmit\}/);
        const button = /<Button(?=[^>]*type="submit")[\s\S]*?<\/Button>/.exec(form)?.[0] ?? "";
        for (const marker of busyMarkers(ui, "busy")) expect(button, name).toContain(marker);
        expect(button.match(DISABLED), name).toBeNull();
        expect(form, name).toContain("{error}");
      }
      expect(file("reset-password-form.tsx")).toMatch(/autoComplete="new-password"[^>]*minLength=\{8\}/);
      expect(file("auth-form.tsx")).toMatch(/\{mode === "sign-in" \? \(\s*<Link href="\/forgot-password"/);
    },
  );

  it("the sign-in page checks the emailed link's token, says how it went, and signs in with it", () => {
    const page = TEMPLATE_FILES["auth-better-auth"]["src/app/(auth)/sign-in/page.tsx"] ?? "";
    expect(page).toContain("const verificationToken = await workingLinkToken(query.verify);");
    expect(page).toContain("notice={signInNotice(query, verificationToken !== undefined)}");
    expect(page).toContain("verificationToken={verificationToken}");
    expect(authFile("use-auth-form.ts")).toContain("{ headers: { [VERIFICATION_HEADER]: verificationToken } }");
    for (const ui of UI_LIBRARIES) {
      expect(UI_LAYERS[ui].auth["src/components/auth/auth-form.tsx"], ui).toMatch(
        /useAuthForm\(\s*mode,\s*verificationToken,\s*\)/,
      );
    }
  });

  it.each(UI_LIBRARIES)("%s: sign-out shows a loading state, stays focusable, and toasts its errors", (ui) => {
    const source = UI_LAYERS[ui].auth["src/components/auth/sign-out-button.tsx"] ?? "";
    const button = /<Button(?=[^>]*onClick=)[\s\S]*?<\/Button>/.exec(source)?.[0] ?? "";
    for (const marker of busyMarkers(ui, "pending")) expect(button).toContain(marker);
    expect(button.match(DISABLED)).toBeNull();
    expect(source).toMatch(/useSignOut\(\(message\) =>\s*toast/);
  });

  it("the sign-out hook reports a refused request and a network failure, and only refreshes on success", () => {
    const hook = TEMPLATE_FILES["auth-better-auth"]["src/components/auth/use-sign-out.ts"];
    expect(hook).toContain("export function useSignOut(onError: (message: string) => void)");
    expect(hook).toMatch(/const \{ error \} = await authClient\.signOut\(\);\s*if \(error\) onError\(/);
    expect(hook).toMatch(/\} catch \{\s*onError\(/);
    expect(hook).toMatch(/else router\.refresh\(\);/);
  });

  // One guard for the whole form: Enter during an OAuth redirect must not also start an email sign-in.
  it.each([
    ["src/components/auth/use-auth-form.ts", "onSubmit", true],
    ["src/components/auth/use-auth-form.ts", "onSocial", true],
    ["src/components/auth/use-sign-out.ts", "signOut", false],
  ] as const)(
    "%s: %s is ignored while any request of the hook is running (the button is no longer disabled)",
    (file, handler, leavesOnSuccess) => {
      const hook = TEMPLATE_FILES["auth-better-auth"][file];
      expect(hook.match(/useRef\(false\)/g)).toHaveLength(1);
      const body = new RegExp(`const ${handler} = async[\\s\\S]*?\\n  \\};`).exec(hook)?.[0] ?? "";
      expect(body).toMatch(
        /^\s*(?:event\.preventDefault\(\);\s*)?if \(running\.current\) return;\s*running\.current = true;/m,
      );
      const release = body.lastIndexOf("running.current = false;");
      expect(release).toBeGreaterThan(0);
      // On success the page is leaving (provider redirect, or "/"): stay busy until it has, so nothing is sent twice.
      if (leavesOnSuccess) {
        const success = body.indexOf("if (!failure) {");
        expect(success).toBeGreaterThan(0);
        expect(body.indexOf("return;", success)).toBeLessThan(release);
      } else expect(body).toMatch(/finally \{[^}]*running\.current = false;/);
    },
  );
});

describe("auth layout (visual review, 17/12)", () => {
  it.each(UI_LIBRARIES)("%s: the form footer is stacked, so a spinner in the submit button can't reflow it", (ui) => {
    const form = UI_LAYERS[ui].auth["src/components/auth/auth-form.tsx"] ?? "";
    const footer = /<CardFooter className="([^"]*)"/.exec(form)?.[1] ?? "";
    expect(footer.split(" ")).toContain("flex-col");
    expect(footer).not.toMatch(/\bflex-wrap\b|\bjustify-between\b/);
  });

  it.each(UI_LIBRARIES)("%s: the signed-in row wraps and breaks a long email (320px screens)", (ui) => {
    const status = UI_LAYERS[ui].auth["src/components/auth/auth-status.tsx"] ?? "";
    expect(status).toMatch(
      /<div className="flex flex-wrap items-center [^"]*">\s*<p className="[^"]*\bmin-w-0\b[^"]*\bbreak-all\b/,
    );
  });

  it("shadcn: Sign out is a plain button (shadcn's Button has no default type, so it would submit a form)", () => {
    const button = UI_LAYERS.shadcn.auth["src/components/auth/sign-out-button.tsx"] ?? "";
    expect(button).toMatch(/<Button\s+type="button"/);
  });

  it("shadcn: busy buttons keep their idle background on hover (they must not look clickable)", () => {
    const form = UI_LAYERS.shadcn.auth["src/components/auth/auth-form.tsx"] ?? "";
    const signOut = UI_LAYERS.shadcn.auth["src/components/auth/sign-out-button.tsx"] ?? "";
    expect(/<Button(?=[^>]*type="submit")[^>]*>/.exec(form)?.[0]).toContain("aria-busy:hover:bg-primary");
    for (const source of [form.slice(form.indexOf("providers.map")), signOut]) {
      expect(source).toContain("aria-busy:hover:bg-background");
      expect(source).toContain("dark:aria-busy:hover:bg-input/30");
    }
  });

  it("shadcn: toasts use sonner's rich colors, with light-mode error/success text darkened to WCAG AA", () => {
    const layout = UI_LAYERS.shadcn.app["src/app/layout.tsx"] ?? "";
    expect(layout).toMatch(/<Toaster\s+richColors\b/);
    // sonner 2's light defaults (hsl(360 100% 45%), hsl(140 100% 27%)) are 4.35:1 and 4.26:1 on their backgrounds.
    expect(layout).toContain("[--error-text:hsl(360,100%,40%)] dark:[--error-text:hsl(358,100%,81%)]");
    expect(layout).toContain("[--success-text:hsl(140,100%,22%)] dark:[--success-text:hsl(150,86%,65%)]");
  });
});

it("every library ships a globals.css for layout.tsx to import", () => {
  for (const ui of UI_LIBRARIES) expect(Object.keys(UI_LAYERS[ui].app), ui).toContain("src/app/globals.css");
});
