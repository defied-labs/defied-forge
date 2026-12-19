import { forwardRef, type HTMLAttributes } from "react";
import { slotClass, variantData, type StyleSlots } from "@defied/prism-core";
import { tailwindSlots } from "@defied/prism-core/tailwind";

// Filled in by `prism add` from the component's recipe.
const slots: StyleSlots = tailwindSlots({
  "root": {
    "base": "inline-flex items-center gap-prism-1 border border-solid rounded-prism-full font-prism-sans font-prism-medium leading-prism-tight whitespace-nowrap align-middle [&_[data-part=icon]]:inline-flex [&_[data-part=icon]]:shrink-0 [&_[data-part=icon]]:w-[1em] [&_[data-part=icon]]:h-[1em]",
    "variants": {
      "status": {
        "neutral": "data-[status=neutral]:[--badge-bg:var(--prism-color-neutral-bg)] data-[status=neutral]:[--badge-fg:var(--prism-color-neutral-fg)] data-[status=neutral]:[--badge-border:var(--prism-color-neutral-border)] data-[status=neutral]:[--badge-solid:var(--prism-color-neutral-solid)] data-[status=neutral]:[--badge-solid-fg:var(--prism-color-solid-fg)]",
        "primary": "data-[status=primary]:[--badge-bg:var(--prism-color-primary-subtle)] data-[status=primary]:[--badge-fg:var(--prism-color-primary-subtle-fg)] data-[status=primary]:[--badge-border:var(--prism-color-primary-border)] data-[status=primary]:[--badge-solid:var(--prism-color-primary)] data-[status=primary]:[--badge-solid-fg:var(--prism-color-primary-fg)]",
        "info": "data-[status=info]:[--badge-bg:var(--prism-color-info-bg)] data-[status=info]:[--badge-fg:var(--prism-color-info-fg)] data-[status=info]:[--badge-border:var(--prism-color-info-border)] data-[status=info]:[--badge-solid:var(--prism-color-info-solid)] data-[status=info]:[--badge-solid-fg:var(--prism-color-solid-fg)]",
        "success": "data-[status=success]:[--badge-bg:var(--prism-color-success-bg)] data-[status=success]:[--badge-fg:var(--prism-color-success-fg)] data-[status=success]:[--badge-border:var(--prism-color-success-border)] data-[status=success]:[--badge-solid:var(--prism-color-success-solid)] data-[status=success]:[--badge-solid-fg:var(--prism-color-solid-fg)]",
        "warning": "data-[status=warning]:[--badge-bg:var(--prism-color-warning-bg)] data-[status=warning]:[--badge-fg:var(--prism-color-warning-fg)] data-[status=warning]:[--badge-border:var(--prism-color-warning-border)] data-[status=warning]:[--badge-solid:var(--prism-color-warning-solid)] data-[status=warning]:[--badge-solid-fg:var(--prism-color-solid-fg)]",
        "danger": "data-[status=danger]:[--badge-bg:var(--prism-color-danger-bg)] data-[status=danger]:[--badge-fg:var(--prism-color-danger-fg)] data-[status=danger]:[--badge-border:var(--prism-color-danger-border)] data-[status=danger]:[--badge-solid:var(--prism-color-danger-solid)] data-[status=danger]:[--badge-solid-fg:var(--prism-color-solid-fg)]"
      },
      "variant": {
        "subtle": "data-[variant=subtle]:bg-(--badge-bg) data-[variant=subtle]:text-(--badge-fg) data-[variant=subtle]:border-(--badge-border)",
        "solid": "data-[variant=solid]:bg-(--badge-solid) data-[variant=solid]:text-(--badge-solid-fg) data-[variant=solid]:border-transparent",
        "outline": "data-[variant=outline]:bg-transparent data-[variant=outline]:text-(--badge-fg) data-[variant=outline]:border-(--badge-border)"
      },
      "size": {
        "sm": "data-[size=sm]:text-prism-xs data-[size=sm]:px-prism-1-5 data-[size=sm]:min-h-[1.25rem]",
        "md": "data-[size=md]:text-prism-sm data-[size=md]:px-prism-2 data-[size=md]:min-h-[1.5rem]"
      }
    }
  }
});

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  status?: "neutral" | "primary" | "info" | "success" | "warning" | "danger";
  variant?: "subtle" | "solid" | "outline";
  size?: "sm" | "md";
}

/**
 * A small, non-interactive label. Color alone doesn't carry meaning: make
 * the text say the status ("Failed", not just a red dot).
 */
export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(
  ({ status = "neutral", variant = "subtle", size = "md", className, ...props }, ref) => {
    const variants = { status, variant, size };
    return (
      <span
        {...props}
        ref={ref}
        data-slot="badge"
        {...variantData(variants)}
        className={slotClass(slots, "root", variants, className)}
      />
    );
  },
);
Badge.displayName = "Badge";

/** Decorative icon: `<Badge><BadgeIcon><CheckIcon /></BadgeIcon>Paid</Badge>` */
export function BadgeIcon({ children, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span {...props} data-part="icon" aria-hidden="true">
      {children}
    </span>
  );
}
