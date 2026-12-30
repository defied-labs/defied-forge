// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Metadata } from "next";
import { Children, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GET, generateStaticParams } from "@/app/og/[...slug]/route";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { JsonLd } from "@/components/site/json-ld";
import { fullTitle, type JsonLdData, pageMetadata, SITE_URL } from "@/lib/seo";
import { sitePages } from "@/lib/site-pages";

const APP_DIR = join(process.cwd(), "src/app");
const DOCS_DIR = join(process.cwd(), "content/docs");

/** "(site)/new/page.tsx" is served at "/new": folders in parentheses are not in the address. */
function sitePath(file: string): string {
  return `/${file.replace(/\([^)]*\)\//g, "").replace(/\/?page\.tsx$/, "")}`;
}

/** The structured data a page puts in its output, found in what the component returns. */
function jsonLdIn(node: ReactNode): JsonLdData[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<{ data: JsonLdData; children?: ReactNode }>(child)) return [];
    return child.type === JsonLd ? [child.props.data] : jsonLdIn(child.props.children);
  });
}

/** The addresses the files on disk are served at, found without the code under test. */
function pathsOnDisk(): string[] {
  const site = readdirSync(APP_DIR, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /(^|\/)page\.tsx$/.test(file) && !file.startsWith("docs/"))
    .map(sitePath);
  const docs = readdirSync(DOCS_DIR, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith(".mdx"))
    .map((file) => `/docs/${file.replace(/\.mdx$/, "")}`.replace(/\/index$/, ""));
  return [...site, ...docs].sort();
}

const pages = sitePages();

describe("SEO", () => {
  it("the sitemap lists every page on disk once, on the real host", () => {
    const expected = pathsOnDisk().map((path) => new URL(path, "https://forge.defied.dev").href);
    expect(expected.length).toBeGreaterThan(10);
    expect(
      sitemap()
        .map(({ url }) => url)
        .sort(),
    ).toEqual(expected.sort());
  });

  it("titles and descriptions are unique and fit in a search result", () => {
    expect(new Set(pages.map(fullTitle)).size).toBe(pages.length);
    expect(new Set(pages.map(({ description }) => description)).size).toBe(pages.length);
    for (const page of pages) {
      expect(fullTitle(page).length, page.path).toBeLessThanOrEqual(70);
      expect(page.description.length, page.path).toBeGreaterThanOrEqual(70);
      expect(page.description.length, page.path).toBeLessThanOrEqual(160);
    }
  });

  it("every site page exports the metadata of its own address", async () => {
    const all = import.meta.glob<{ metadata?: Metadata }>("../src/app/**/page.tsx");
    const modules = Object.entries(all)
      .map(([file, load]) => ({ file: file.replace("../src/app/", ""), load }))
      .filter(({ file }) => !file.startsWith("docs/"));
    expect(modules.length).toBeGreaterThanOrEqual(3);
    for (const { file, load } of modules) {
      const path = sitePath(file);
      const page = pages.find((entry) => entry.path === path);
      expect(page, path).toBeDefined();
      if (page) expect((await load()).metadata, path).toEqual(pageMetadata(page));
    }
  });

  it("metadata has the canonical, Open Graph and Twitter tags of the page", () => {
    const image = {
      url: "https://forge.defied.dev/og/docs/x.png",
      width: 1200,
      height: 630,
      alt: "Some title · Defied Forge",
    };
    const text = { title: "Some title · Defied Forge", description: "Some description" };
    expect(pageMetadata({ path: "/docs/x", title: "Some title", description: "Some description" })).toEqual({
      title: { absolute: text.title },
      description: text.description,
      alternates: { canonical: "https://forge.defied.dev/docs/x" },
      openGraph: {
        ...text,
        type: "website",
        siteName: "Defied Forge",
        locale: "en_US",
        url: "https://forge.defied.dev/docs/x",
        images: [image],
      },
      twitter: { ...text, card: "summary_large_image", images: [image] },
    });
  });

  it("each docs page answers with its own metadata, and its canonical has no query", async () => {
    const { generateMetadata } = await import("@/app/docs/[[...slug]]/page");
    for (const page of pages.filter(({ path }) => path.startsWith("/docs"))) {
      const slug = page.path.split("/").slice(2);
      const metadata = await generateMetadata({ params: Promise.resolve({ slug }) });
      expect(metadata.alternates?.canonical).toBe(`${SITE_URL}${page.path}`);
      // From the file, not from the code under test.
      const name = slug.join("/") || "index";
      const mdx = readFileSync(join(DOCS_DIR, `${name}.mdx`), "utf8");
      const seoTitle = /^seoTitle: "(.*)"\r?$/m.exec(mdx)?.[1];
      const description = /^description: "(.*)"\r?$/m.exec(mdx)?.[1];
      expect(seoTitle, name).toBeTruthy();
      expect(metadata.title).toEqual({ absolute: `${seoTitle} · Defied Forge` });
      expect(metadata.description).toBe(description);
    }
  });

  it("every page's social image exists and is a 1200x630 PNG", async () => {
    const drawn = generateStaticParams().map(({ slug }) => `${SITE_URL}/og/${slug.join("/")}`);
    for (const page of pages) {
      const images = pageMetadata(page).openGraph?.images;
      expect(images, page.path).toHaveLength(1);
      expect(drawn, page.path).toContain((images as { url: string }[])[0]?.url);
    }
    const images = new Set<string>();
    for (const { slug } of generateStaticParams()) {
      const response = await GET(new Request(SITE_URL), { params: Promise.resolve({ slug }) });
      const png = Buffer.from(await response.arrayBuffer());
      expect(png.subarray(1, 4).toString()).toBe("PNG");
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
      images.add(png.toString("base64"));
    }
    // Each one is about its own page.
    expect(images.size).toBe(pages.length);
    const missing = await GET(new Request(SITE_URL), { params: Promise.resolve({ slug: ["nope.png"] }) });
    expect(missing.status).toBe(404);
  });

  it("robots.txt keeps crawlers out of the API only and names the sitemap", () => {
    expect(existsSync(join(process.cwd(), "public/robots.txt"))).toBe(false);
    expect(robots()).toEqual({
      rules: { userAgent: "*", allow: "/", disallow: "/api/" },
      sitemap: "https://forge.defied.dev/sitemap.xml",
    });
  });

  it("the home describes the software and a docs page its place in the site", async () => {
    const { default: Home } = await import("@/app/(site)/page");
    const [software, ...others] = jsonLdIn(Home());
    expect(others).toEqual([]);
    expect(software).toMatchObject({
      "@type": "SoftwareApplication",
      name: "Defied Forge",
      url: "https://forge.defied.dev/",
      offers: { price: "0" },
    });

    const { default: DocsPage } = await import("@/app/docs/[[...slug]]/page");
    const crumbs = jsonLdIn(await DocsPage({ params: Promise.resolve({ slug: ["cli", "create"] }) }));
    const item = (position: number, name: string, path: string) => ({
      "@type": "ListItem",
      position,
      name,
      item: `https://forge.defied.dev${path}`,
    });
    expect(crumbs).toEqual([
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          item(1, "Defied Forge", "/"),
          item(2, "Docs", "/docs"),
          item(3, "forge create", "/docs/cli/create"),
        ],
      },
    ]);
  });

  it("structured data can't close its script tag", () => {
    const html = renderToStaticMarkup(<JsonLd data={{ name: "</script><b>" }} />);
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    const json = html.replace(/^<script[^>]*>/, "").replace(/<\/script>$/, "");
    expect(JSON.parse(json)).toEqual({ name: "</script><b>" });
  });
});
