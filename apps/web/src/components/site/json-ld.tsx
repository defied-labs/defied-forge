import type { JsonLdData } from "@/lib/seo";

/** Structured data for search engines. `<` is escaped, so no text in it can close the script tag. */
export function JsonLd({ data }: Readonly<{ data: JsonLdData }>) {
  return (
    <script
      type="application/ld+json"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON built by lib/seo.ts, with `<` escaped.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
