// One .env for the whole repository, loaded before anything reads process.env (this module is imported first).
// In Docker and CI the variables come from the environment instead.
try {
  process.loadEnvFile(new URL("../../../.env", import.meta.url));
} catch {
  // No .env file: use the environment as is.
}
