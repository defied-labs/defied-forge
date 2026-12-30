import {
  ADDONS,
  BACKENDS,
  DATABASES,
  DEFAULTS,
  LAYOUTS,
  type ProjectConfig,
  projectConfigSchema,
  UI_LIBRARIES,
} from "@defied-forge/stack-config";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { generateProject } from "../src";

/**
 * Better Auth rate limits HTTP requests to /api/auth only: `getAuth().api.signInEmail(...)` from a Server Action or
 * another route skips the limit (and the 16 KB body cap in the auth route). Generated code reaches Better Auth's API
 * directly only to read the session; anything else goes through the browser client and the limited route.
 */
const ALLOWED_API_METHODS = new Set(["getSession"]);

/** Where Better Auth itself is configured: `.api` there is the library's own wiring. Any other file is read. */
const isAuthWiring = (path: string) => /(^|\/)src\/lib\/auth\.ts$/.test(path);

/**
 * Each read of a property named `api` in `source`, whatever it is read from: the method called on it, or "api" when it
 * is kept for later. By syntax, not by name: `const a = getAuth(); a.api.signInEmail()` is the same call.
 */
function authApiUses(source: string, path = "file.tsx"): string[] {
  const uses: string[] = [];
  /** The property `node` reads: `x.name`, `x?.name` or `x["name"]`. */
  const property = (node: ts.Node): string | undefined => {
    if (ts.isPropertyAccessExpression(node)) return node.name.text;
    if (!ts.isElementAccessExpression(node)) return undefined;
    return ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : undefined;
  };
  /** The expression around `node`, past what changes nothing: parentheses, `!`, `as`, `satisfies`. */
  const around = (node: ts.Node): ts.Node =>
    ts.isParenthesizedExpression(node.parent) ||
    ts.isNonNullExpression(node.parent) ||
    ts.isAsExpression(node.parent) ||
    ts.isSatisfiesExpression(node.parent)
      ? around(node.parent)
      : node.parent;
  const visit = (node: ts.Node): void => {
    if (property(node) === "api") uses.push(property(around(node)) ?? "api");
    // const { api } = ..., const { api: server } = ..., ({ auth: { api } }) => ...
    if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
      const name = node.propertyName ?? node.name;
      if ((ts.isIdentifier(name) || ts.isStringLiteral(name)) && name.text === "api") uses.push("api");
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true));
  return uses;
}

describe("authApiUses", () => {
  it.each([
    ["getAuth().api.signInEmail({ body })", ["signInEmail"]],
    ["await getAuth()\n  .api.signUpEmail({ body })", ["signUpEmail"]],
    ["auth.api.sendVerificationEmail({ body })", ["sendVerificationEmail"]],
    ['auth.api["resetPassword"]({ body })', ["resetPassword"]],
    ["getAuth()?.api?.changePassword({})", ["changePassword"]],
    ["const server = getAuth().api;\nserver.signInEmail({ body });", ["api"]],
    ["const { api } = getAuth();", ["api"]],
    ["const { api: server } = await auth;", ["api"]],
    ["getAuth().api.getSession({ headers })", ["getSession"]],
    ['const url = "https://x.dev"; getAuth().api.signInEmail({})', ["signInEmail"]],
    // Each of these got past a pattern that looked for the names getAuth and auth (test-authenticator, 26/12).
    ["const a = getAuth(); a.api.signInEmail({ body })", ["signInEmail"]],
    ["(await getAuth()).api.signInEmail({ body })", ["signInEmail"]],
    ["const x = getAuth();\nconst y = x;\ny.api.resetPassword({ body })", ["resetPassword"]],
    ['import { getAuth as server } from "@/lib/auth"; server().api.signOut({})', ["signOut"]],
    ["(getAuth().api as Api)!.setPassword({})", ["setPassword"]],
    ["function send({ api }: Auth) { return api.signInEmail({}); }", ["api"]],
    ['const { "api": server } = getAuth();', ["api"]],
  ])("finds %j", (source, expected) => {
    expect(authApiUses(source)).toEqual(expected);
  });

  it.each([
    "authClient.signIn.email({ email })",
    "fetch('/api/auth/sign-in/email')",
    "const api = createApi();",
    "// auth.api.accountInfo needs it",
    "/** `getAuth().api` (each endpoint) */",
    'const text = "getAuth().api.signInEmail()";',
    "const [api] = clients;",
    'import { api } from "@/lib/api"; api("/health");',
  ])("ignores %j", (source) => {
    expect(authApiUses(source)).toEqual([]);
  });
});

function authStacks(): ProjectConfig[] {
  const configs: ProjectConfig[] = [];
  for (const layout of LAYOUTS)
    for (const backend of BACKENDS)
      for (const ui of UI_LIBRARIES)
        for (const database of DATABASES) {
          const config = {
            ...DEFAULTS,
            name: "shop",
            layout,
            backend,
            ui,
            database,
            auth: "better-auth",
            addons: [...ADDONS],
          } as ProjectConfig;
          if (projectConfigSchema.safeParse(config).success) configs.push(config);
        }
  return configs;
}

describe("generated code calls Better Auth's server API only to read the session", () => {
  const stacks = authStacks();

  it("covers every layout, backend, UI library and auth database", () => {
    expect(stacks.length).toBeGreaterThanOrEqual(LAYOUTS.length * BACKENDS.length * UI_LIBRARIES.length);
  });

  it.each(stacks.map((config) => [`${config.layout} ${config.backend} ${config.ui} ${config.database}`, config]))(
    "%s",
    (_name, config) => {
      const { tree } = generateProject(config as ProjectConfig);
      const found: string[] = [];
      let sessionReads = 0;
      for (const [path, content] of tree) {
        if (!/\.(ts|tsx|mts|js|mjs)$/.test(path) || isAuthWiring(path) || /\.test\.tsx?$/.test(path)) continue;
        for (const use of authApiUses(content, path)) {
          if (use === "getSession") sessionReads++;
          if (!ALLOWED_API_METHODS.has(use)) found.push(`${path}: ${use}`);
        }
      }
      expect(found).toEqual([]);
      // The session read was among the files scanned: the filter above leaves in the ones that use the API.
      expect(sessionReads).toBeGreaterThan(0);
    },
  );

  it("the README says why", () => {
    const { tree } = generateProject(stacks[0] as ProjectConfig);
    expect(tree.get("README.md")).toMatch(/rate limit[\s\S]*\/api\/auth[\s\S]*getAuth\(\)\.api/);
  });
});
