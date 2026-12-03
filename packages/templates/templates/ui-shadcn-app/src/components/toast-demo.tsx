"use client";

import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function ToastDemo() {
  return (
    <Button
      onClick={() => toast.success("shadcn/ui is wired", { description: "Components live in src/components/ui." })}
    >
      Show a toast
    </Button>
  );
}
