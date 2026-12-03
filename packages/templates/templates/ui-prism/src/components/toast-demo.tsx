"use client";

import { Button, toast } from "@/components/ui";

export function ToastDemo() {
  return (
    <Button
      onClick={() =>
        toast({ status: "success", title: "Prism is wired", description: "Components live in src/components/ui." })
      }
    >
      Show a toast
    </Button>
  );
}
