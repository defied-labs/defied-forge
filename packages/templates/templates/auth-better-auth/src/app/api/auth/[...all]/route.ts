import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth";
import { devRequestProblem } from "@/lib/auth-env";
import { AUTH_MAX_BODY, withBodyLimit } from "@/lib/body-limit";

/** Under next dev, auth answers only this machine's browser: not the network, a proxy or a tunnel (403). */
function refuseUnderDev(request: Request): Response | undefined {
  const problem = devRequestProblem(request);
  return problem ? Response.json({ message: problem }, { status: 403 }) : undefined;
}

// Every Better Auth endpoint: /api/auth/sign-up/email, /api/auth/sign-in/email, /api/auth/get-session...
export function GET(request: Request) {
  return refuseUnderDev(request) ?? toNextJsHandler(getAuth()).GET(request);
}

// Bodies over 16 KB are refused (413) before Better Auth reads, logs or stores any of them (src/lib/body-limit.ts).
export async function POST(request: Request) {
  const refused = refuseUnderDev(request);
  if (refused) return refused;
  const limited = await withBodyLimit(request, AUTH_MAX_BODY);
  if (limited instanceof Response) return limited;
  return toNextJsHandler(getAuth()).POST(limited);
}
