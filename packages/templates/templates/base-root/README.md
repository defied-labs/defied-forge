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

The dev server listens on this machine only (`-H localhost`): it runs without the production checks. To open it from a
phone on a network you trust, start it from the Next.js app's folder with `npx next dev -H <this computer's address>`
(such as 192.168.1.20) and browse to that address on port 3000. Not `-H 0.0.0.0`: Next.js then blocks part of what the
page loads, and its buttons do nothing. If the project has authentication, read "From a phone or a remote machine"
below first: rate limiting is off under `dev`. A separate API server listens on localhost outside production.

## UI

<!-- forge:slot readme-ui -->
<!-- forge:slot readme-sections -->

## License

The generated code belongs to you, with no restrictions (MIT-0). Defied Forge claims no rights over it.
