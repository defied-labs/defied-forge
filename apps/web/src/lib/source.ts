import { loader } from "fumadocs-core/source";
import { metaSchema, pageSchema } from "fumadocs-core/source/schema";
import { defineDocs } from "fumadocs-mdx/macro";

export const DOCS_ROUTE = "/docs";

/**
 * `seoTitle` is the title in search results, where "Exit codes" alone says nothing; `title` stays the short one of the
 * menu and the heading. Both it and `description` are required: a page without them fails the build.
 */
const docsPageSchema = pageSchema.extend({
  seoTitle: pageSchema.shape.title,
  description: pageSchema.shape.title,
});

const docs = defineDocs({
  dir: "content/docs",
  docs: { schema: docsPageSchema },
  meta: { schema: metaSchema },
});

export const source = loader({ baseUrl: DOCS_ROUTE, source: docs.toFumadocsSource() });
