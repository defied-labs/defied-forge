import type { UiLibrary } from "@defied-forge/stack-config";
import { UI_LINT_NOTE } from "./ui";

/**
 * README sections each module adds at `<!-- forge:slot readme-sections -->` in base's README.md.
 * Kept as plain Markdown without tables so Biome's Markdown formatter leaves them as written.
 * Each starts with a blank line (the marker sits right under the previous paragraph), so sections stay
 * separated by exactly one blank line whichever modules are selected.
 */

/** Where the database code and `.env` live: the app's src/db/, or the shared packages/db in a Turborepo. */
const dbPlaces = (inPackage: boolean) =>
  inPackage
    ? { dir: "packages/db/src", schema: "packages/db/src/schema.ts", env: "the root `.env`" }
    : { dir: "src/db", schema: "src/db/schema.ts", env: "the web app's `.env`" };

/** The database scripts: migrations from the first run, so development and production create tables the same way. */
const dbScriptsReadme = (inPackage: boolean) => {
  const drizzle = inPackage ? "packages/db/drizzle/" : "drizzle/";
  return `- \`db:migrate\` applies the migrations in \`${drizzle}\` (the first one ships with the project). In production run it
  before starting a new version; with Docker, compose's \`migrate\` service runs it before the app starts.
- \`db:generate\` writes a new migration to \`${drizzle}\` after you change the schema; commit it.
- \`db:push\` applies the schema directly, without migrations: for prototyping on a throwaway database only. Don't mix
  it with \`db:migrate\` on the same database (the migration then finds its tables already there).

There is no \`db:studio\` script on purpose: \`drizzle-kit studio\` answers any website open in your browser (it allows
every origin and private-network requests) and runs the SQL it is sent, so a page could read or change the database.
If you run it, close other tabs first and point it at a database you can lose.
`;
};

export const README_DATABASE = (withDocker: boolean, inPackage: boolean) => {
  const at = dbPlaces(inPackage);
  return `
## Database

PostgreSQL through Drizzle ORM. Tables live in \`${at.dir}\`: export new ones from \`${at.schema}\`.
${withDocker ? `\nStart a local Postgres that matches \`DATABASE_URL\` in ${at.env} with \`docker compose up -d --wait db\` (it\nreturns once Postgres accepts connections).\n` : `\nSet \`DATABASE_URL\` in ${at.env} to your Postgres.\n`}
${dbScriptsReadme(inPackage)}`;
};

export const README_SQLITE = (inPackage: boolean) => {
  const at = dbPlaces(inPackage);
  const file = inPackage
    ? "the `local.db` file at the repository root (gitignored; `file:../../local.db` is relative to the folder each app\nruns in, which its scripts set)"
    : "the `local.db` file (gitignored)";
  return `
## Database

SQLite through Drizzle ORM and libSQL: the database is ${file}. Tables live in
\`${at.dir}\`: export new ones from \`${at.schema}\`. \`DATABASE_URL\` also accepts a hosted libSQL (Turso) URL.

${dbScriptsReadme(inPackage)}`;
};

export const README_TURBOREPO = `
## Monorepo

Turborepo: the Next.js app is \`apps/web\`, the API server \`apps/api\` (when it runs on its own), and the database
\`packages/db\` (\`@repo/db\`, shared by both and built to \`dist/\` first). Root scripts run each task in every package
that has it (\`turbo run build\`), cached in \`.turbo\`. One \`.env\` at the root serves every app. The web app calls the
API through \`API_URL\` (see \`apps/web/src/lib/api.ts\`); add shared code as more \`packages/*\`.
`;

export const README_AUTH = `
## Authentication

Better Auth with email and password: \`/sign-up\`, \`/sign-in\`, \`/forgot-password\`, and the session on the home page. An email and
password account signs in only after its email is verified (below).
Server code reads the session with \`getAuth().api.getSession({ headers })\` from \`src/lib/auth.ts\`;
client components use \`authClient\` from \`src/lib/auth-client.ts\`.

### Sign in with GitHub or Google

Both are wired in and off until configured: set a provider's client ID and secret in \`.env\` and restart, and its
"Continue with" button appears on \`/sign-in\` and \`/sign-up\`.

- GitHub: New OAuth App at https://github.com/settings/developers. Callback URL:
  \`http://localhost:3000/api/auth/callback/github\`. Set \`GITHUB_CLIENT_ID\` and \`GITHUB_CLIENT_SECRET\`.
- Google: OAuth client ID (Web application) at https://console.cloud.google.com/apis/credentials. Authorized redirect
  URI: \`http://localhost:3000/api/auth/callback/google\`. Set \`GOOGLE_CLIENT_ID\` and \`GOOGLE_CLIENT_SECRET\`.

On another port (\`dev --port 3101\`, or 3000 taken), GitHub and Google send you back to that port, so allow its
callback URL too: the dev server prints the exact URLs when it starts. A GitHub OAuth App takes up to 10 callback
URLs; Google wants each one listed. This follows the port only while \`BETTER_AUTH_URL\` is unset or still
\`http://localhost:3000\`: a value you changed (port forwarding, \`https://localhost\`) is used as written.

A GitHub/Google sign-in is linked to an email and password account with the same email only once that account's
email is verified: before that, linking would hand the account to whoever registered the address first. An account nobody
verified is deleted after 24 hours (Email, below), and the sign-in then creates its own.

In production, register the same paths on your public URL (\`BETTER_AUTH_URL\`). Other providers Better Auth supports
(Discord, Microsoft...) follow the same pattern in \`src/lib/oauth.ts\`.

### From a phone or a remote machine

Under \`dev\`, sign-in works only on \`http://localhost\`. Opened at a network address, the pages load but sign-in and
sign-up answer "Invalid origin". That is not a lock: under \`dev\` rate limiting and the production checks are off, so
whoever reaches the server can try passwords without limit. Never point a tunnel (ngrok, cloudflared, \`ssh -R\`) at it.

- Android phone on a USB cable: from the Next.js app's folder run \`npx next dev -H 127.0.0.1\` (the address \`adb\`
  connects to) and \`adb reverse tcp:3000 tcp:3000\`, then open \`http://localhost:3000\` on the phone.
- Any phone: a production build behind a tunnel with an https address. Run \`build\`, then \`npx next start -H 127.0.0.1\`
  from the Next.js app's folder, with \`BETTER_AUTH_URL\` set to that address and \`AUTH_IP_HEADER\` to the header the
  tunnel puts the client IP in (\`cf-connecting-ip\` for Cloudflare), and point the tunnel at
  \`http://127.0.0.1:3000\`. Not plain \`start\`: it listens on your network too, where anyone could skip the tunnel,
  make up that header and guess passwords without limit. Sign in with an account you verified under \`dev\`: without
  \`RESEND_API_KEY\` this server sends no email and prints no link.
- Codespaces, a dev container or a server over SSH: connect with VS Code on your computer and forward port 3000 to the
  same port. The app is then on your own \`http://localhost:3000\`.

### Email

Sign-up sends a link to verify the email address. It opens \`/sign-in?verify=...\` and does nothing by itself: the
address is verified when the account's password is entered there. Anyone can register someone else's address with a
password of their own, and a link that verified by itself would have the owner verify that account for them. Until then
sign-in answers "Email not verified" (403). After a sign-up, \`src/components/auth/inbox-panel.tsx\` replaces the form
and says to check the inbox; after a refused sign-in it also sends a new link, at most 3 times per 10 minutes per client
IP. Sign-up answers the same for an email that already has an account, so it doesn't tell who is registered (that
address gets no email).

An account nobody verified is deleted 24 hours after its sign-up (\`src/lib/unverified-accounts.ts\`), so a registered
address isn't blocked for its owner: when someone signs up, signs in or asks for a link with that address, and a few at
a time after any sign-up. Only accounts with a password, no session and no GitHub or Google sign-in. Two things to know:

- Users you import with a password need \`emailVerified: true\`, or they are deleted too.
- A table of yours that references \`user\` needs \`onDelete: "cascade"\`: an account with a row there can't be deleted
  otherwise (the log says so), and its address stays taken.

\`/forgot-password\` mails a link to choose a new password: it works once, for an hour, and at most 3 can be asked for
per 10 minutes per client IP. The answer is the same for an address without an account. A new password signs the user
out everywhere, ends any other reset link they were sent, and marks the address verified, since the link proves the mailbox is theirs. That is also how someone takes
back an account another person registered with their address.

Whoever asks, per 10 minutes the app mails one address at most 3 verification and 3 reset links, and everyone together
at most 30 verification links, at most 5 at once (\`src/lib/email/email-limits.ts\`, counters in the \`rate_limit\`
table): rotating IPs can't turn sign-up into a mail cannon. Reset links have no total, so nobody can use it up and stop
everyone else's: they go only to accounts that exist. One client IP can sign
up 5 times per 10 minutes (\`customRules\` in \`src/lib/auth.ts\`): raise it if many people share one, like an office or a
classroom. Past an email limit the email is skipped silently, so raise \`EMAIL_LIMITS.total\` if you expect bursts of real
sign-ups.

- Without \`RESEND_API_KEY\` (the local \`.env\`), emails are printed to the server log: sign up, then open the link
  from the terminal running \`dev\`. A deployed app (\`BETTER_AUTH_URL\` not on localhost) prints no link and sends
  nothing: anyone who reads the logs could take over accounts with them. Until you set the key nobody can verify an
  address, so nobody who signs up with a password can sign in; the server says so when it starts.
- With \`RESEND_API_KEY\` (https://resend.com/api-keys) and \`EMAIL_FROM\` (an address on a domain you verified in
  Resend), they are sent through Resend. Another provider: add a sender in \`src/lib/email/send-email.ts\`.
- Sending runs after the response, and a failed send is logged, never shown: a sign-up can't be timed or made to fail
  differently for an existing account.

### Deploying

- \`BETTER_AUTH_SECRET\`: \`.env\` has a random one for this machine. Use a different one in production
  (\`openssl rand -base64 32\`), set in your platform's environment, never in the image or the repository. The app
  refuses to start in production with a missing, short (under 32 characters) or repetitive (under 16 distinct
  characters) secret, one with a space or line break in it, or with \`BETTER_AUTH_SECRETS\` or \`BETTER_AUTH_TRUSTED_ORIGINS\` set (list extra origins in
  \`trustedOrigins\` in \`src/lib/auth.ts\` instead).
- \`BETTER_AUTH_URL\`: the public \`https://\` URL (\`http://\` only for localhost). The app refuses to start in
  production without it, and requests from any other origin are rejected.
- Sign-in is rate limited per client IP, and in production the server won't start until you say where that IP comes
  from. Pick what matches what is in front of the app:
  - A proxy or CDN that puts the client IP, one address, in a header, and is the only way to reach the app:
    \`AUTH_IP_HEADER\` with that header, e.g. \`cf-connecting-ip\` on Cloudflare (allow only Cloudflare's addresses to
    reach the app, or anyone can send that header), \`x-real-ip\` set by your nginx. Not \`x-forwarded-for\` alone:
    the app refuses it on a server (below).
  - Proxies that append to \`x-forwarded-for\`: \`TRUSTED_PROXIES\` with the addresses or CIDR ranges of every hop
    between the internet and the app, CDN ranges included. Ranges must be at least /8 (IPv4) or /29 (IPv6), and
    should be only your own proxies': an address anyone can rent (a public cloud range) could pick its own client IP.
  - Either way, the proxy must be the only way to reach the app: a client that reaches its port directly sends its own
    header (with \`TRUSTED_PROXIES\`, its own \`x-forwarded-for\`) and picks a new IP on every request. Keep the port
    private: \`next start -H 127.0.0.1\` (or \`HOSTNAME=127.0.0.1\` for \`.next/standalone\`'s \`server.js\`) when the
    proxy runs on the same machine; with Docker, publish the port to the proxy only (\`-p 127.0.0.1:3000:3000\`, or no
    \`-p\` and the proxy on the same Docker network) and firewall it everywhere else.
  - If Better Auth can't find one client IP (a hop missing from \`TRUSTED_PROXIES\`, or \`x-forwarded-for\` with several
    addresses and no \`TRUSTED_PROXIES\`), it logs a warning once and every visitor shares one limit: 3 sign-ins per 10
    seconds for everyone. Check the logs after deploying.
  - The local \`.env\` says \`x-forwarded-for\`: fine on this machine, and accepted only while \`BETTER_AUTH_URL\` is on
    localhost (a production run here). On a server the app refuses it without \`TRUSTED_PROXIES\`: proxies append
    to it and clients can send their own, so anyone could pick a new IP on every request and never be limited.
- The rate limit covers requests to \`/api/auth/*\` only. A Server Action or route that calls \`getAuth().api\` to sign
  in, sign up, send an email or change a password skips it (and the auth route's body size cap): call those from the
  browser through \`authClient\`, or add a limit of your own. This project calls \`getAuth().api\` only to read the
  session.
- \`RESEND_API_KEY\` and \`EMAIL_FROM\`: without the key the app still starts, with a warning, but sends no email:
  nobody can verify an address (so nobody who signs up with a password can sign in) or reset a password. With the key, a
  missing or malformed \`EMAIL_FROM\` stops it from starting.
- Never serve \`next dev\` on a public URL: rate limiting and every check above are off under it. It refuses to start
  when \`BETTER_AUTH_URL\` isn't on localhost, but can't see a tunnel or a proxy in front of it.
- Never deploy a development build (\`next build --debug-prerender\`, or \`experimental.allowDevelopmentBuild\` in
  \`next.config\`): it turns off every production check above. \`next start\` refuses to serve one. To debug
  one on your machine, start it with \`ALLOW_DEVELOPMENT_BUILD=1\` on the command line (never in \`.env\`, which
  travels with compose and \`.next/standalone\`) and \`BETTER_AUTH_URL\` on \`http://localhost\`: it counts only there.
`;

export const README_DOCKER = `
## Docker

\`docker compose up --build\` runs everything locally: the app, its services and a one-shot step that creates the
tables. Its ports listen on 127.0.0.1 only: it is a local stack, not a deployment. \`docker build .\` produces the
production image (Next.js standalone output, non-root user). Secrets are never baked in: pass the variables listed in
\`.env.example\` at runtime. Don't deploy a \`.next/standalone\` built on your machine: Next copies your \`.env\` into it.
`;

export const README_CI = (lockfile: string) => `
## CI

\`.github/workflows/ci.yml\` runs lint, type check, tests and build on every push to \`main\` and every pull request.
Commit \`${lockfile}\` so CI installs exactly what you tested.
`;

export const README_TESTS = (turborepo: boolean) => `
## Tests

Vitest: \`test\` runs the suite once, \`test:watch\` reruns on change${turborepo ? " (run it in `apps/web`, where the tests are)" : ""}.
Tests live next to the code as \`*.test.ts\`. The project ships tests only for code worth testing (auth's production
checks, the API client): with none, \`test\` passes (\`passWithNoTests\`) until you add one.
`;

export const README_ESLINT = (ui: UiLibrary) => `
## Lint and format

ESLint with Next.js's rules (Core Web Vitals, TypeScript) and Prettier: \`lint\` checks both, \`format\` fixes both.
${UI_LINT_NOTE[ui]}
`;

export const README_LINT = (ui: UiLibrary) => `
## Lint and format

Biome: \`lint\` checks, \`format\` fixes. ${UI_LINT_NOTE[ui]}
`;

export const README_AGENTS = `
## AI coding agents

\`AGENTS.md\` tells AI coding agents (Codex, Cursor, Copilot, and Claude Code through \`CLAUDE.md\`) how to work in this
project: the commands, where things live and the rules that keep it safe. Update it when the project changes.
`;
