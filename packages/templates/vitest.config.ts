import { defineConfig } from "vitest/config";

export default defineConfig({
  // templates/** holds the generated projects' own files: their example tests don't run here. auth-better-auth's lib tests do
  // (auth-env.test.ts, email/): they ship to users and tests the template next to it, so a change that breaks a production guard fails here too.
  // web-api-client's api.test.ts too (turborepo stacks with an API server and Vitest).
  test: {
    include: [
      "test/**/*.test.ts",
      "templates/auth-better-auth/src/lib/**/*.test.ts",
      "templates/web-api-client/src/lib/**/*.test.ts",
    ],
  },
});
