import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth";
import { AUTH_MAX_BODY, withBodyLimit } from "@/lib/body-limit";

// Every Better Auth endpoint: /api/auth/sign-up/email, /api/auth/sign-in/email, /api/auth/get-session...
export function GET(request: Request) {
  return toNextJsHandler(getAuth()).GET(request);
}

// Bodies over 16 KB are refused (413) before Better Auth reads, logs or stores any of them (src/lib/body-limit.ts).
export async function POST(request: Request) {
  const limited = await withBodyLimit(request, AUTH_MAX_BODY);
  if (limited instanceof Response) return limited;
  return toNextJsHandler(getAuth()).POST(limited);
}
