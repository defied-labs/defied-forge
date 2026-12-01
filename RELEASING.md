# Releasing @defied/forge-cli

Releases are cut by [Changesets](.changeset/README.md) and published by `.github/workflows/release.yml` with npm
provenance. Nothing is published from a laptop.

## Every release

1. Changes that users notice come with a changeset (`pnpm changeset`).
2. On `main`, the release workflow opens or updates the **Version packages** pull request.
3. Before merging it, the build matrix must be green for the commit: run **Build matrix** (`matrix.yml`) with
   `set: weekly` from the Actions tab if the last scheduled weekly run isn't for this commit. Every combination must
   pass, or the failing option is removed from the menu before release.
4. Merge the pull request. The workflow type-checks and tests, then `scripts/publish-cli.mjs` builds, stages a clean
   package (dist, README, LICENSE; no internal packages) and runs `npm publish --provenance`. It also tags the
   release and creates the GitHub release.
5. Deploy the site (landing, `/new`, `/docs`, `/schema/forge-v1.json`) from the same commit, so the docs match the
   published CLI.
6. Check: `npx @defied/forge-cli@<version> create check --yes --no-git` works from an empty folder, and the npm page
   shows the provenance badge linking to the workflow run.

## One-time setup (before 0.1.0)

Order matters: npm only lets you configure trusted publishing for a package that already exists.

1. **Make the repository public** (`defied-labs/defied-forge`): npm provenance requires a public source repository.
2. **npm organization `@defied`**: require two-factor authentication for every member (Organization settings, Members).
3. **GitHub environment**: create the environment `npm` (Settings, Environments) and restrict it to the `main`
   branch. The release job runs in it, and npm will only accept publishes from it. Required reviewers are optional:
   they would also gate every "Version packages" update.
4. **First publish**: create a short-lived *granular* npm token: under "Packages and scopes" give **Read and write**
   to the `@defied` scope (the "Organizations" permission does not allow publishing), tick **Bypass two-factor
   authentication** (the org requires 2FA), 1-day expiry. Save it as the secret `NPM_TOKEN` of the `npm` environment (only the release job can read it), merge the
   first **Version packages** pull request, then **delete the secret and revoke the token** right away.
5. **Trusted publishing, just before the second release**: on npmjs.com, open `@defied/forge-cli`, Settings,
   Trusted publishing, add GitHub Actions with repository `defied-labs/defied-forge`, workflow `release.yml` and
   environment `npm`. A new trusted-publisher configuration must publish within 2 days or it lapses, so set it up when
   the next release is ready, not right after 0.1.0. With `NPM_TOKEN` gone, the workflow authenticates with OIDC.
6. Once a trusted publish has succeeded, choose **Require two-factor authentication and disallow tokens** in the
   package settings, so nobody can publish outside the workflow.
7. Set the site's public URL in `apps/cli/package.json` (`homepage`) and in `apps/cli/README.md` once it exists; they
   point at the GitHub repository until then.

## Known quirk

The "Version packages" pull request is opened with the workflow's `GITHUB_TOKEN`, and GitHub doesn't start other
workflows (CI) for events created by that token. Before merging it, trigger CI by closing and reopening the pull
request, or push an empty commit to its branch. The release job's own `verify` step tests the merge commit anyway.
