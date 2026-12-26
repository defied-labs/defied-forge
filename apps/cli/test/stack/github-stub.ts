import { writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { join } from "node:path";
import { root } from "./stack.js";

/**
 * A stand-in for GitHub's OAuth and API endpoints, for one user whose single email GitHub says is verified, plus the
 * preload that sends the app's fetches to github.com and api.github.com here (`/<host><path>`). Better Auth hardcodes
 * those hosts. Each request is recorded as "METHOD /host/path body".
 */
export async function startGitHubStub(user: { id: number; login: string; name: string; email: string }) {
  const requests: string[] = [];
  const server = createHttpServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on("end", () => {
      requests.push(`${request.method} ${request.url} ${body}`);
      const path = new URL(request.url ?? "/", "http://stub").pathname;
      const answer =
        path === "/github.com/login/oauth/access_token"
          ? { access_token: "stub-access-token", token_type: "bearer", scope: "read:user,user:email" }
          : path === "/api.github.com/user"
            ? { ...user, avatar_url: "https://avatars.example.com/u/4242" }
            : path === "/api.github.com/user/emails"
              ? [{ email: user.email, primary: true, verified: true, visibility: "public" }]
              : undefined;
      response.writeHead(answer ? 200 : 404, { "content-type": "application/json" });
      response.end(JSON.stringify(answer ?? { message: "Not Found" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  const preload = join(root, "github-stub-preload.mjs");
  writeFileSync(
    preload,
    `const stub = process.env.FORGE_GITHUB_STUB;
const original = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!stub || (url.hostname !== "github.com" && url.hostname !== "api.github.com")) return original(input, init);
  const target = new URL(\`/\${url.hostname}\${url.pathname}\${url.search}\`, stub);
  return input instanceof Request ? original(new Request(target, input), init) : original(target, init);
};
`,
  );
  return {
    url,
    preload,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
