import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/docs/page";
import { createRelativeLink } from "fumadocs-ui/mdx";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getMDXComponents } from "@/components/mdx";
import { JsonLd } from "@/components/site/json-ld";
import { breadcrumbJsonLd, type Crumb, pageMetadata, SITE_NAME } from "@/lib/seo";
import { docsSeo } from "@/lib/site-pages";
import { DOCS_ROUTE, source } from "@/lib/source";

type Props = Readonly<{ params: Promise<{ slug?: string[] }> }>;

export default async function Page({ params }: Props) {
  const page = source.getPage((await params).slug);
  if (!page) notFound();
  const MDX = page.data.body;
  const crumbs: readonly Crumb[] = [
    { name: SITE_NAME, path: "/" },
    { name: "Docs", path: DOCS_ROUTE },
    ...(page.url === DOCS_ROUTE ? [] : [{ name: page.data.title, path: page.url }]),
  ];

  return (
    <DocsPage toc={page.data.toc} full={page.data.full}>
      <JsonLd data={breadcrumbJsonLd(crumbs)} />
      <DocsTitle className="font-display font-normal">{page.data.title}</DocsTitle>
      <DocsDescription>{page.data.description}</DocsDescription>
      <DocsBody>
        <MDX components={getMDXComponents({ a: createRelativeLink(source, page) })} />
      </DocsBody>
    </DocsPage>
  );
}

export function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = source.getPage((await params).slug);
  if (!page) notFound();
  return pageMetadata(docsSeo(page));
}
