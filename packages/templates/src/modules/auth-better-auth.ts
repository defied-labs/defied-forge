import type { Module } from "@defied-forge/generator";
import { TEMPLATE_FILES } from "../generated/files";
import { README_AUTH } from "../readme";

/**
 * Better Auth with email + password on the Drizzle Postgres database: server instance,
 * /api/auth route, client, sign-in/sign-up pages and the session on the home page.
 * SQLite lands in M3 (different Drizzle provider), so it stays pending until then.
 */
export const authBetterAuth: Module = {
  id: "auth/better-auth",
  when: (config) => config.auth === "better-auth" && config.database === "postgres-drizzle",
  implements: () => ["auth:better-auth"],
  files: TEMPLATE_FILES["auth-better-auth"],
  packageJson: { root: { dependencies: ["better-auth"] } },
  env: [
    {
      key: "BETTER_AUTH_SECRET",
      example: "",
      description: "Signs sessions and cookies. Generate one with `openssl rand -base64 32`; never commit the real value.",
      local: "secret",
    },
    {
      key: "BETTER_AUTH_URL",
      example: "http://localhost:3000",
      description: "Public URL of the app (Better Auth's base URL). Required in production, with https.",
    },
    {
      key: "AUTH_IP_HEADER",
      example: "",
      description: "Header holding the real client IP for rate limiting, set by your proxy/CDN (e.g. cf-connecting-ip). Empty: x-forwarded-for.",
    },
    {
      key: "TRUSTED_PROXIES",
      example: "",
      description: "Comma-separated IPs/CIDRs of proxies that append to x-forwarded-for (e.g. your load balancer). Empty: none.",
    },
  ],
  slots: {
    "schema-exports": 'export * from "./auth-schema";',
    "home-imports": 'import { AuthStatus } from "@/components/auth/auth-status";',
    "home-actions": "<AuthStatus />",
    "home-included": '"Better Auth: email and password sign-in",',
    "readme-sections": README_AUTH,
  },
};
