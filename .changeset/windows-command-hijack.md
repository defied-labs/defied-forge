---
"@defied/forge-cli": patch
---

Security: `forge create` and `forge generate` no longer run programs that a cloned repository controls.

- git and the package manager are found on PATH only and started by absolute path. On Windows, a `git.exe` or `git.com` in the folder forge runs in was used before PATH. PATH folders inside that folder or the new project, and any `node_modules` folder (`npx`, `pnpm dlx` and `bunx` put `node_modules/.bin` first on PATH), are skipped on every OS.
- On Windows, programs started by forge or by its dependencies no longer look in their own current folder.
- `--install` skips the install, with a message, when a `package.json` or `pnpm-workspace.yaml` sits above the new project: the package manager could make that folder the workspace root and run its scripts.
