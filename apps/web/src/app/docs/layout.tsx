import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { source } from "@/lib/source";

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <DocsLayout
      tree={source.getPageTree()}
      nav={{
        title: (
          <span className="font-display text-lg text-prism-fg">
            Defied <span className="text-prism-link">Forge</span>
          </span>
        ),
        url: "/",
      }}
      links={[
        { text: "Builder", url: "/new" },
        { text: "Pricing", url: "/pricing" },
      ]}
    >
      {children}
    </DocsLayout>
  );
}
