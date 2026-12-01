# Changesets

Every change to `@defied/forge-cli` that users will notice gets a changeset: run `pnpm changeset`, pick the bump
(patch, minor, major) and describe the change for the CHANGELOG. On `main`, the release workflow opens a
"Version packages" pull request; merging it publishes to npm with provenance.

Internal packages (`@defied-forge/*`, `web`) are private and bundled into the CLI: they are never versioned or published.
