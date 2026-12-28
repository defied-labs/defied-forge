---
"@defied/forge-cli": patch
---

Fixes for `git` and `--install` after a project is written:

- Run from the home folder, `forge create` finds npm, pnpm, bun, volta and nvm installs below it again, and from a drive's root (`C:\`, `/`) it finds git and the package manager. 0.2.0 ignored every PATH entry below the folder it ran in. A `git` or package manager in that folder itself, in the new project, or in a `node_modules` below or above them still never runs.
- A project path too long for Windows to start a program in is reported as that, not as "pnpm was not found" or "git was not found".
- `--install` is no longer skipped because of a plain `package.json` in a folder above the project: only below a workspace root (`workspaces` in `package.json`, or `pnpm-workspace.yaml`).
- On Windows, a git hook that runs past the time limit is stopped together with the shell programs it is running, such as `sleep` or `npx`. Before, those kept running.
- On Windows, `--install` in a network folder (`\\server\share`) with a package manager that is a `.cmd` file (npm, pnpm) says it can't run there. It ran the install in `C:\Windows` before, and could report success.
