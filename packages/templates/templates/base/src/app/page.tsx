// forge:slot home-imports
import { ToastDemo } from "@/components/toast-demo";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui";
import { SITE_NAME } from "@/lib/site";

const INCLUDED = [
  "Next.js App Router with TypeScript",
  "Tailwind CSS v4",
  "Defied Prism components in src/components/ui",
  // forge:slot home-included
];

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center px-prism-4 py-prism-12">
      <Card variant="outlined">
        <CardHeader>
          <CardTitle level={1}>{SITE_NAME}</CardTitle>
          <CardDescription>
            Created with Defied Forge. Edit <code className="font-prism-mono">src/app/page.tsx</code> to get started.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex list-disc flex-col gap-prism-1 pl-prism-5 text-prism-sm text-prism-muted-fg">
            {INCLUDED.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-between gap-prism-4">
          <ToastDemo />
          {/* forge:slot home-actions */}
        </CardFooter>
      </Card>
    </main>
  );
}
