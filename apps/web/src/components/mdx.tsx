import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { CompatibilityRules, RunOptionsTable, StackOptionsTable } from "@/components/docs/schema-docs";
import { CommandBox } from "@/components/site/command-box";

/** Components available in every MDX page under content/docs. */
export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    CommandBox,
    CompatibilityRules,
    RunOptionsTable,
    StackOptionsTable,
    ...components,
  } satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
