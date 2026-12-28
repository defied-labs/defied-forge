import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  // test/auth-harness runs a generated project's Better Auth: its `@/` is that project's src/, and Next isn't installed here.
  resolve: {
    alias: {
      "@": path("./tmp/auth-harness/src"),
      "next/server": path("./test/auth-harness/next-server.ts"),
      "next/navigation": path("./test/auth-harness/next-navigation.ts"),
    },
  },
  // templates/** holds the generated projects' own files: their example tests don't run here. auth-better-auth's lib tests do
  // (auth-env.test.ts, email/): they ship to users and tests the template next to it, so a change that breaks a production guard fails here too.
  // web-api-client's api.test.ts too (turborepo stacks with an API server and Vitest).
  test: {
    globalSetup: ["test/auth-harness/setup.ts"],
    include: [
      "test/**/*.test.ts",
      "templates/auth-better-auth/src/lib/**/*.test.ts",
      "templates/web-api-client/src/lib/**/*.test.ts",
    ],
  },
});
