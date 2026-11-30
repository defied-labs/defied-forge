import type { ReactNode } from "react";
import { Display, Eyebrow, Lead } from "./typography";

/** Page-width wrapper shared by header, sections and footer. */
export function Container({
  className = "",
  children,
}: Readonly<{ className?: string; children: ReactNode }>) {
  return (
    <div className={`mx-auto w-full max-w-6xl px-4 sm:px-6 ${className}`}>
      {children}
    </div>
  );
}

export type SectionProps = Readonly<{
  id?: string;
  eyebrow?: string;
  title?: ReactNode;
  description?: ReactNode;
  className?: string;
  children?: ReactNode;
}>;

/** A titled block of a page. Title/description are optional so it also works as plain spacing. */
export function Section({
  id,
  eyebrow,
  title,
  description,
  className = "",
  children,
}: SectionProps) {
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section
      id={id}
      aria-labelledby={title ? headingId : undefined}
      className={`py-16 sm:py-24 ${className}`}
    >
      <Container>
        {eyebrow || title || description ? (
          <header className="mb-10 flex max-w-2xl flex-col gap-3">
            {eyebrow ? <Eyebrow>// {eyebrow}</Eyebrow> : null}
            {title ? (
              <div id={headingId}>
                <Display>{title}</Display>
              </div>
            ) : null}
            {description ? <Lead>{description}</Lead> : null}
          </header>
        ) : null}
        {children}
      </Container>
    </section>
  );
}
