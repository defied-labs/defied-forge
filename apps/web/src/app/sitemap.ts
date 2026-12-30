import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/seo";
import { sitePages } from "@/lib/site-pages";

/** No `lastModified`: the build doesn't know when a page's content changed, and search engines ignore wrong dates. */
export default function sitemap(): MetadataRoute.Sitemap {
  return sitePages().map(({ path }) => ({ url: absoluteUrl(path) }));
}
