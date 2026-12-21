import { defineConfig } from "vitest/config";

export default defineConfig({
  // templates/** holds the generated projects' own files: their example tests don't run here. auth-env.test.ts does:
  // it ships to users and tests the template next to it, so a change that breaks a production guard fails here too.
  test: { include: ["test/**/*.test.ts", "templates/auth-better-auth/src/lib/auth-env.test.ts"] },
});
