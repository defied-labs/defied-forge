# __projectName__

Created with Defied Forge. `forge.json` records the stack it was generated from.

## Develop

Install dependencies with the package manager you chose, then:

| Script        | What it does                                  |
| ------------- | --------------------------------------------- |
| `dev`         | Start the dev server on http://localhost:3000 |
| `build`       | Production build                              |
| `start`       | Serve the production build                    |
| `check-types` | Generate route types and run the type checker |

The dev server listens on this machine only (`-H localhost`): it runs without the production checks, so it shouldn't
be reachable from the network you're on. To open it from a phone on a network you trust, start it from the Next.js
app's folder with `npx next dev -H 0.0.0.0` and browse to this computer's address on port 3000. A project with
authentication refuses that (rate limiting is off under `dev`, so anyone who reached it could use sign-in): try it from
a phone on a production build (`build`, then `start`). Don't point a tunnel (ngrok, cloudflared, `ssh -R`) at the dev
server either. A separate API server listens on localhost outside production.

## UI

<!-- forge:slot readme-ui -->
<!-- forge:slot readme-sections -->

## License

The generated code belongs to you, with no restrictions (MIT-0). Defied Forge claims no rights over it.
