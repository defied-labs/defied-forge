"use client";

import { forwardRef, type ButtonHTMLAttributes, type MouseEvent } from "react";
import { slotClass, variantData, type StyleSlots } from "@defied/prism-core";
import { tailwindSlots } from "@defied/prism-core/tailwind";

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Required: an icon-only button has no visible text to name it. */
  "aria-label": string;
  variant?: "primary" | "secondary" | "outline" | "ghost" | "destructive";
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  /** Shows a spinner and ignores activation while staying focusable. */
  loading?: boolean;
}

// Filled in by `prism add` from the component's recipe.
const slots: StyleSlots = tailwindSlots({
  "root": {
    "base": "relative inline-flex items-center justify-center shrink-0 box-border p-0 border border-solid [line-height:1] font-prism-regular [transition:background-color_var(--prism-duration-fast)_var(--prism-easing-standard),_border-color_var(--prism-duration-fast)_var(--prism-easing-standard),_color_var(--prism-duration-fast)_var(--prism-easing-standard)] focus-visible:[outline:var(--prism-focus-ring-width)_solid_var(--prism-color-ring)] focus-visible:[outline-offset:var(--prism-focus-ring-offset)] disabled:opacity-(--prism-opacity-disabled) disabled:cursor-not-allowed data-[state=loading]:[cursor:wait] [&_[data-part=icon]]:inline-flex [&_[data-part=icon]]:items-center [&_[data-part=icon]]:justify-center [&_[data-part=icon]]:w-[1.25em] [&_[data-part=icon]]:h-[1.25em] [&_[data-part=spinner]]:inline-block [&_[data-part=spinner]]:w-[1em] [&_[data-part=spinner]]:h-[1em] [&_[data-part=spinner]]:rounded-prism-full [&_[data-part=spinner]]:border-2 [&_[data-part=spinner]]:border-solid [&_[data-part=spinner]]:[border-top-color:currentColor] [&_[data-part=spinner]]:[border-right-color:transparent] [&_[data-part=spinner]]:[border-bottom-color:currentColor] [&_[data-part=spinner]]:[border-left-color:currentColor] [&_[data-part=spinner]]:[animation:prism-spin_700ms_linear_infinite] select-none cursor-pointer",
    "variants": {
      "variant": {
        "primary": "data-[variant=primary]:bg-prism-primary data-[variant=primary]:text-prism-primary-fg data-[variant=primary]:border-transparent data-[variant=primary]:enabled:not-aria-disabled:hover:bg-prism-primary-hover data-[variant=primary]:enabled:not-aria-disabled:active:bg-prism-primary-active",
        "secondary": "data-[variant=secondary]:bg-prism-secondary data-[variant=secondary]:text-prism-secondary-fg data-[variant=secondary]:border-transparent data-[variant=secondary]:enabled:not-aria-disabled:hover:bg-prism-secondary-hover data-[variant=secondary]:enabled:not-aria-disabled:active:bg-prism-secondary-active",
        "destructive": "data-[variant=destructive]:bg-prism-destructive data-[variant=destructive]:text-prism-destructive-fg data-[variant=destructive]:border-transparent data-[variant=destructive]:enabled:not-aria-disabled:hover:bg-prism-destructive-hover data-[variant=destructive]:enabled:not-aria-disabled:active:bg-prism-destructive-active",
        "outline": "data-[variant=outline]:bg-transparent data-[variant=outline]:text-prism-fg data-[variant=outline]:border-prism-border-strong data-[variant=outline]:enabled:not-aria-disabled:hover:bg-prism-ghost-hover data-[variant=outline]:enabled:not-aria-disabled:active:bg-prism-ghost-active",
        "ghost": "data-[variant=ghost]:bg-transparent data-[variant=ghost]:border-transparent data-[variant=ghost]:enabled:not-aria-disabled:hover:bg-prism-ghost-hover data-[variant=ghost]:enabled:not-aria-disabled:active:bg-prism-ghost-active data-[variant=ghost]:text-inherit"
      },
      "size": {
        "xs": "data-[size=xs]:w-(--prism-control-xs) data-[size=xs]:h-(--prism-control-xs) data-[size=xs]:text-prism-sm data-[size=xs]:rounded-prism-sm",
        "sm": "data-[size=sm]:w-(--prism-control-sm) data-[size=sm]:h-(--prism-control-sm) data-[size=sm]:text-prism-sm data-[size=sm]:rounded-prism-md",
        "md": "data-[size=md]:w-(--prism-control-md) data-[size=md]:h-(--prism-control-md) data-[size=md]:text-prism-md data-[size=md]:rounded-prism-md",
        "lg": "data-[size=lg]:w-(--prism-control-lg) data-[size=lg]:h-(--prism-control-lg) data-[size=lg]:text-prism-lg data-[size=lg]:rounded-prism-lg",
        "xl": "data-[size=xl]:w-(--prism-control-xl) data-[size=xl]:h-(--prism-control-xl) data-[size=xl]:text-prism-xl data-[size=xl]:rounded-prism-lg"
      }
    }
  }
});

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      variant = "ghost",
      size = "md",
      loading = false,
      disabled = false,
      type = "button",
      className,
      children,
      onClick,
      ...props
    },
    ref,
  ) => {
    const variants = { variant, size };
    const inert = disabled || loading;

    return (
      <button
        {...props}
        ref={ref}
        type={type}
        // Loading stays focusable (aria-disabled) so focus isn't lost mid-action
        disabled={disabled}
        aria-disabled={loading || undefined}
        aria-busy={loading || undefined}
        data-state={disabled ? "disabled" : loading ? "loading" : "idle"}
        // A component composing this one (e.g. a dialog trigger) may name the slot
        data-slot={(props as { "data-slot"?: string })["data-slot"] ?? "icon-button"}
        {...variantData(variants)}
        className={slotClass(slots, "root", variants, className)}
        onClick={(event: MouseEvent<HTMLButtonElement>) => {
          if (inert) {
            event.preventDefault();
            return;
          }
          onClick?.(event);
        }}
      >
        {loading ? (
          <span data-part="spinner" aria-hidden="true" />
        ) : (
          <span data-part="icon" aria-hidden="true">
            {children}
          </span>
        )}
      </button>
    );
  },
);

IconButton.displayName = "IconButton";
