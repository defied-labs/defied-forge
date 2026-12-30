import type { Metadata } from "next";

/** Where the site is served. Fixed, not read from the environment: previews must name the real site as canonical. */
export const SITE_URL = "https://forge.defied.dev";
export const SITE_NAME = "Defied Forge";
export const OG_SIZE = { width: 1200, height: 630 } as const;

const REPOSITORY_URL = "https://github.com/defied-labs/defied-forge";
const NPM_URL = "https://www.npmjs.com/package/@defied/forge-cli";

/** What search engines and link previews say about one page. `path` starts with "/" and has no query. */
export type PageSeo = Readonly<{ path: string; title: string; description: string }>;

export const HOME_SEO: PageSeo = {
  path: "/",
  title: "Defied Forge: Next.js starter generator with auth, database and Docker",
  description:
    "Generate a Next.js project that already works: Better Auth, Postgres or SQLite with Drizzle, a Hono or NestJS API, tests, CI and Docker. Free and open source.",
};

export const BUILDER_SEO: PageSeo = {
  path: "/new",
  title: "Next.js stack builder",
  description:
    "Choose auth, database, API, UI library and tooling for your Next.js project in the browser. Only options that work together, then one command to copy.",
};

export const PRICING_SEO: PageSeo = {
  path: "/pricing",
  title: "Pricing: free Next.js project generator",
  description:
    "Defied Forge is free and MIT licensed: the CLI, the web builder and every stack option, from a single Next.js app to a Turborepo monorepo with NestJS.",
};

/** The pages outside /docs. The docs describe themselves in their front matter (see site-pages.ts). */
export const MARKETING_PAGES: readonly PageSeo[] = [HOME_SEO, BUILDER_SEO, PRICING_SEO];

export function absoluteUrl(path: string): string {
  return new URL(path, SITE_URL).href;
}

/** Path of the page's social image, served by app/og/[...slug]/route.tsx. */
export function ogImagePath(path: string): string {
  return `/og${path === "/" ? "/home" : path}.png`;
}

/** The home's title already starts with the name; every other page gets it at the end. */
export function fullTitle({ path, title }: PageSeo): string {
  return path === "/" ? title : `${title} · ${SITE_NAME}`;
}

export function pageMetadata(page: PageSeo): Metadata {
  const title = fullTitle(page);
  const { description } = page;
  const image = { url: absoluteUrl(ogImagePath(page.path)), ...OG_SIZE, alt: title };
  return {
    title: { absolute: title },
    description,
    // Without the query: /new keeps its options there, and every combination is the same page.
    alternates: { canonical: absoluteUrl(page.path) },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: "en_US",
      url: absoluteUrl(page.path),
      title,
      description,
      images: [image],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export type JsonLdData = Readonly<Record<string, unknown>>;

/** Only facts: no ratings or reviews, since nobody has left any. */
export function softwareJsonLd(): JsonLdData {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SITE_NAME,
    description: HOME_SEO.description,
    url: absoluteUrl("/"),
    image: absoluteUrl(ogImagePath("/")),
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Windows, macOS, Linux",
    license: `${REPOSITORY_URL}/blob/main/LICENSE`,
    offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
    publisher: { "@type": "Organization", name: "Defied Labs", url: "https://defied.dev" },
    sameAs: [REPOSITORY_URL, NPM_URL],
  };
}

export type Crumb = Readonly<{ name: string; path: string }>;

export function breadcrumbJsonLd(crumbs: readonly Crumb[]): JsonLdData {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map(({ name, path }, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name,
      item: absoluteUrl(path),
    })),
  };
}
