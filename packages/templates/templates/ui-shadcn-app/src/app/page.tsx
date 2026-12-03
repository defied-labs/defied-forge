// forge:slot home-imports
import { ToastDemo } from "@/components/toast-demo";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { SITE_NAME } from "@/lib/site";

const INCLUDED = [
  "Next.js App Router with TypeScript",
  "Tailwind CSS v4",
  "shadcn/ui components in src/components/ui",
  // forge:slot home-included
];

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl">{SITE_NAME}</h1>
          </CardTitle>
          <CardDescription>
            Created with Defied Forge. Edit <code className="font-mono">src/app/page.tsx</code> to get started.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-muted-foreground text-sm">
            {INCLUDED.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </CardContent>
        <CardFooter className="flex flex-wrap items-center justify-between gap-4">
          <ToastDemo />
          {/* forge:slot home-actions */}
        </CardFooter>
      </Card>
    </main>
  );
}
