import { SiteFooter, SiteHeader } from "@/components/site/site-chrome";

/** Marketing pages: our header and footer. /docs uses Fumadocs' DocsLayout instead. */
export default function SiteLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex min-h-svh flex-col">
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}
