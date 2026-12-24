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
import { describe, expect, it } from "vitest";
import { generateProject } from "../src";

/**
 * Better Auth rate limits HTTP requests to /api/auth only: `getAuth().api.signInEmail(...)` from a Server Action or
 * another route skips the limit (and the 16 KB body cap in the auth route). Generated code reaches Better Auth's API
 * directly only to read the session; anything else goes through the browser client and the limited route.
 */
const ALLOWED_API_METHODS = new Set(["getSession"]);

/** Where Better Auth itself is configured and served: `.api` there is the library's own wiring. */
const isAuthWiring = (path: string) => /(^|\/)src\/(app\/api\/auth\/|lib\/auth\.ts$)/.test(path);

/** Each direct use of Better Auth's server API in `source`: the method called, or "api" when it can't be told. */
function authApiUses(text: string): string[] {
  // Comments mention the API (auth-hooks.ts, auth-rate-limit.ts); a `//` after ':' is a URL, not a comment.
  const source = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");
  const uses: string[] = [];
  // getAuth().api.method / auth.api.method / auth?.api["method"]
  for (const match of source.matchAll(
    /(?:getAuth\(\s*\)|\bauth)\s*\??\.\s*api\b\s*(?:\??\.\s*(\w+)|\[\s*["'`](\w+)["'`]\s*\])?/g,
  )) {
    uses.push(match[1] ?? match[2] ?? "api");
  }
  // const { api } = getAuth() / const { api: server } = auth
  for (const _ of source.matchAll(/\{[^}]*\bapi\b[^}]*\}\s*=\s*(?:await\s+)?(?:getAuth\(\s*\)|\bauth\b)/g)) {
    uses.push("api");
  }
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
  ])("finds %j", (source, expected) => {
    expect(authApiUses(source)).toEqual(expected);
  });

  it.each([
    "authClient.signIn.email({ email })",
    "fetch('/api/auth/sign-in/email')",
    "const api = createApi();",
    "// auth.api.accountInfo needs it",
    "/** `getAuth().api` (each endpoint) */",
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
      for (const [path, content] of tree) {
        if (!/\.(ts|tsx|mts|js|mjs)$/.test(path) || isAuthWiring(path) || /\.test\.tsx?$/.test(path)) continue;
        for (const use of authApiUses(content)) if (!ALLOWED_API_METHODS.has(use)) found.push(`${path}: ${use}`);
      }
      expect(found).toEqual([]);
      // The session read itself is there: the check scans the files that use the API.
      expect([...tree.values()].some((content) => authApiUses(content).includes("getSession"))).toBe(true);
    },
  );

  it("the README says why", () => {
    const { tree } = generateProject(stacks[0] as ProjectConfig);
    expect(tree.get("README.md")).toMatch(/rate limit[\s\S]*\/api\/auth[\s\S]*getAuth\(\)\.api/);
  });
});
