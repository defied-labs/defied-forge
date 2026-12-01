import { forgeJsonJsonSchema } from "@defied-forge/stack-config";

// JSON Schema of forge.json v1, generated from the same zod schema the CLI validates with. Static: built once.
export const dynamic = "force-static";

export function GET() {
  return Response.json(forgeJsonJsonSchema(), { headers: { "content-type": "application/schema+json" } });
}
