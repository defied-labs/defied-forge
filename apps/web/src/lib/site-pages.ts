import { MARKETING_PAGES, type PageSeo } from "@/lib/seo";
import { source } from "@/lib/source";

type DocsEntry = ReturnType<typeof source.getPages>[number];

export function docsSeo(page: DocsEntry): PageSeo {
  return { path: page.url, title: page.data.seoTitle, description: page.data.description };
}

/** Every page to index. The sitemap and the social images both read it, so a new docs page is in both. */
export function sitePages(): readonly PageSeo[] {
  return [...MARKETING_PAGES, ...source.getPages().map(docsSeo)];
}
