# Working in this repository

Instructions for AI coding agents (Codex, Cursor, Copilot, Claude Code through `CLAUDE.md`) working in this
repository. Defied Forge generated the project; `forge.json` records the stack. Keep this file current when you
change how the project is built, tested or laid out: the next agent reads it before anything else.

## Commands

Run these from the repository root.

<!-- forge:slot agents-commands -->

## Where things live

<!-- forge:slot agents-layout -->

## Rules

- TypeScript is strict. Fix type errors instead of silencing them with `any` or `@ts-ignore`.
- Pages and layouts are Server Components by default. Add `"use client"` only to components that need state,
  effects or browser APIs, and never import server-only code (database, secrets) into them.
- Never print, log or commit a secret. `.env` is local and gitignored; it never goes in an image or the repository.
<!-- forge:slot agents-rules -->
