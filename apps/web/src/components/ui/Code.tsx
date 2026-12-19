import { forwardRef, type HTMLAttributes } from "react";
import { slotClass, type StyleSlots } from "@defied/prism-core";
import { tailwindSlots } from "@defied/prism-core/tailwind";

export type CodeProps = HTMLAttributes<HTMLElement>;

// Filled in by `prism add` from the component's recipe.
const slots: StyleSlots = tailwindSlots({
  "root": {
    "base": "font-prism-mono [font-size:0.85em] font-prism-medium text-prism-fg bg-prism-muted border border-solid border-prism-border rounded-prism-md py-[0.1em] px-[0.4em] [line-height:inherit] [white-space:break-spaces] [overflow-wrap:anywhere] [box-decoration-break:clone]",
    "variants": {}
  }
});

/** Inline code. */
export const Code = forwardRef<HTMLElement, CodeProps>(({ className, ...props }, ref) => (
  <code {...props} ref={ref} data-slot="code" className={slotClass(slots, "root", {}, className)} />
));

Code.displayName = "Code";
