import { brandTheme } from "@defied-forge/brand";
import { ImageResponse } from "next/og";
import { OG_SIZE, ogImagePath, SITE_NAME, SITE_URL } from "@/lib/seo";
import { sitePages } from "@/lib/site-pages";

// One PNG per page, all drawn at build time; any other address is a 404.
export const dynamic = "force-static";
export const dynamicParams = false;

type Context = Readonly<{ params: Promise<{ slug: string[] }> }>;

export function generateStaticParams(): { slug: string[] }[] {
  return sitePages().map(({ path }) => ({ slug: ogImagePath(path).split("/").slice(2) }));
}

export async function GET(_request: Request, { params }: Context): Promise<Response> {
  const requested = `/og/${(await params).slug.join("/")}`;
  const page = sitePages().find(({ path }) => ogImagePath(path) === requested);
  if (!page) return new Response("Not found", { status: 404 });

  const colors = brandTheme("dark");
  // The name is already in the corner.
  const title = page.title.replace(`${SITE_NAME}: `, "");
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 72,
        backgroundColor: colors.bg,
        color: colors.fg,
        borderBottom: `16px solid ${colors.primary}`,
      }}
    >
      <div style={{ display: "flex", fontSize: 40 }}>
        Defied<span style={{ color: colors.primary, marginLeft: 12 }}>Forge</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontSize: 68, lineHeight: 1.1, letterSpacing: -2 }}>{title}</div>
        <div style={{ display: "flex", marginTop: 28, fontSize: 30, lineHeight: 1.4, color: colors["muted-fg"] }}>
          {page.description}
        </div>
      </div>
      <div style={{ display: "flex", fontSize: 28, color: colors.primary }}>{new URL(SITE_URL).host}</div>
    </div>,
    OG_SIZE,
  );
}
