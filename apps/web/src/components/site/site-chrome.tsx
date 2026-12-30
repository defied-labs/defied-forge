import type { Route } from "next";
import Link from "next/link";
import { Container } from "./layout";
import { ThemeToggle } from "./theme-toggle";

/**
 * Next 16 typedRoutes emits only `/docs/${slug}` for the optional catch-all
 * app/docs/[[...slug]], although "/docs" itself is served. Cast once, here.
 */
export const DOCS_HOME = "/docs" as Route;

export const NAV: readonly Readonly<{ href: Route; label: string }>[] = [
  { href: "/new", label: "Builder" },
  { href: DOCS_HOME, label: "Docs" },
  { href: "/pricing", label: "Pricing" },
];

/** "Defied Forge" with the product word in the brand color, mirroring "Defied Prism". */
export function Wordmark() {
  return (
    <Link
      href="/"
      className="font-display text-xl text-prism-fg rounded-prism-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-prism-ring"
      aria-label="Defied Forge home"
    >
      Defied <span className="text-prism-link">Forge</span>
    </Link>
  );
}

const navLink =
  "rounded-prism-md px-2 py-1 text-prism-sm text-prism-muted-fg transition-colors hover:text-prism-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-prism-ring";

export function SiteHeader() {
  return (
    <>
      <header className="sticky top-0 z-40 border-b border-prism-border bg-prism-bg/80 backdrop-blur">
        <Container className="flex h-16 items-center justify-between gap-4">
          <Wordmark />
          <nav aria-label="Main" className="hidden items-center gap-4 sm:flex">
            {NAV.map((item) => (
              <Link key={item.href} href={item.href} className={navLink}>
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              href="/new"
              className="hidden sm:inline-flex min-h-(--prism-control-sm) items-center rounded-prism-md bg-prism-primary px-prism-3 text-prism-sm font-prism-medium text-prism-primary-fg transition-colors hover:bg-prism-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-prism-ring"
            >
              Get started
            </Link>
          </div>
        </Container>
      </header>
      <nav aria-label="Main (mobile)" className="flex justify-center gap-4 border-b border-prism-border py-2 sm:hidden">
        {NAV.map((item) => (
          <Link key={item.href} href={item.href} className={navLink}>
            {item.label}
          </Link>
        ))}
      </nav>
    </>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-prism-border py-10">
      <Container className="flex flex-col gap-4 text-prism-sm text-prism-muted-fg sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <Wordmark />
          <p>Early access. Every option generates working code.</p>
        </div>
        <nav aria-label="Footer" className="flex gap-4">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className={navLink}>
              {item.label}
            </Link>
          ))}
        </nav>
      </Container>
    </footer>
  );
}
