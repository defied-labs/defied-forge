---
"@defied/forge-cli": minor
---

New addon `agent-rules` (on by default): generated projects get an `AGENTS.md` for AI coding agents (Codex, Cursor,
Copilot, and Claude Code through a `CLAUDE.md` that imports it). It is written for the chosen stack: the package
manager's commands, where the app, API, database and auth code live, and the rules that keep the project safe
(migrations instead of `db:push`, the auth checks to keep, how to add UI components). Leave it out with `--addons`
listing the others, or untick it in the wizard or the builder.
