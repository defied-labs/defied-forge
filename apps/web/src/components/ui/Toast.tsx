"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type HTMLAttributes,
  type RefObject,
} from "react";
import { onDismiss, slotClass, variantData, type StyleSlots } from "@defied/prism-core";
import { usePresence } from "@defied/prism-react";
import {
  createToastStore,
  withLeaving,
  type Toast as ToastData,
  type ToastOptions,
  type ToastStore,
} from "@defied/prism-core/components/toast";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { tailwindSlots } from "@defied/prism-core/tailwind";

// Filled in by `prism add` from the component's recipe.
const slots: StyleSlots = tailwindSlots({
  "root": {
    "base": "fixed z-(--prism-z-toast) flex gap-prism-2 [width:max-content] [max-width:calc(100%_-_2rem)] m-0 p-0 pointer-events-none font-prism-sans",
    "variants": {
      "position": {
        "top-start": "data-[position=top-start]:top-prism-4 data-[position=top-start]:[bottom:auto] data-[position=top-start]:[inset-inline-start:var(--prism-space-4)] data-[position=top-start]:[inset-inline-end:auto] data-[position=top-start]:[transform:none] data-[position=top-start]:[flex-direction:column-reverse]",
        "top-center": "data-[position=top-center]:top-prism-4 data-[position=top-center]:[bottom:auto] data-[position=top-center]:left-[50%] data-[position=top-center]:[right:auto] data-[position=top-center]:[transform:translateX(-50%)] data-[position=top-center]:[flex-direction:column-reverse]",
        "top-end": "data-[position=top-end]:top-prism-4 data-[position=top-end]:[bottom:auto] data-[position=top-end]:[inset-inline-start:auto] data-[position=top-end]:[inset-inline-end:var(--prism-space-4)] data-[position=top-end]:[transform:none] data-[position=top-end]:[flex-direction:column-reverse]",
        "bottom-start": "data-[position=bottom-start]:[top:auto] data-[position=bottom-start]:bottom-prism-4 data-[position=bottom-start]:[inset-inline-start:var(--prism-space-4)] data-[position=bottom-start]:[inset-inline-end:auto] data-[position=bottom-start]:[transform:none] data-[position=bottom-start]:flex-col",
        "bottom-center": "data-[position=bottom-center]:[top:auto] data-[position=bottom-center]:bottom-prism-4 data-[position=bottom-center]:left-[50%] data-[position=bottom-center]:[right:auto] data-[position=bottom-center]:[transform:translateX(-50%)] data-[position=bottom-center]:flex-col",
        "bottom-end": "data-[position=bottom-end]:[top:auto] data-[position=bottom-end]:bottom-prism-4 data-[position=bottom-end]:[inset-inline-start:auto] data-[position=bottom-end]:[inset-inline-end:var(--prism-space-4)] data-[position=bottom-end]:[transform:none] data-[position=bottom-end]:flex-col"
      }
    }
  },
  "item": {
    "base": "grid [grid-template-columns:minmax(0,_1fr)] [grid-template-rows:1fr] [animation:prism-slide-in_var(--prism-duration-normal)_var(--prism-easing-emphasized)] [transition:grid-template-rows_var(--prism-duration-normal)_var(--prism-easing-exit),_margin_var(--prism-duration-normal)_var(--prism-easing-exit)] data-[state=closed]:[grid-template-rows:0fr] data-[state=closed]:[margin-block-start:calc(-1_*_var(--prism-space-2))] data-[state=closed]:[--prism-toast-events:none] data-[state=closed]:[animation:prism-slide-out_var(--prism-duration-normal)_var(--prism-easing-exit)_forwards,_prism-fade-out_var(--prism-duration-normal)_var(--prism-easing-exit)_forwards]",
    "variants": {
      "position": {
        "top-start": "data-[position=top-start]:[--prism-slide-x:calc(-100%_-_1rem)] data-[position=top-start]:[--prism-slide-y:0] data-[position=top-start]:[&:is([dir=rtl],[dir=rtl]_*)]:[--prism-slide-x:calc(100%_+_1rem)]",
        "top-center": "data-[position=top-center]:[--prism-slide-x:0] data-[position=top-center]:[--prism-slide-y:calc(-100%_-_1rem)]",
        "top-end": "data-[position=top-end]:[--prism-slide-x:calc(100%_+_1rem)] data-[position=top-end]:[--prism-slide-y:0] data-[position=top-end]:[&:is([dir=rtl],[dir=rtl]_*)]:[--prism-slide-x:calc(-100%_-_1rem)]",
        "bottom-start": "data-[position=bottom-start]:[--prism-slide-x:calc(-100%_-_1rem)] data-[position=bottom-start]:[--prism-slide-y:0] data-[position=bottom-start]:[&:is([dir=rtl],[dir=rtl]_*)]:[--prism-slide-x:calc(100%_+_1rem)]",
        "bottom-center": "data-[position=bottom-center]:[--prism-slide-x:0] data-[position=bottom-center]:[--prism-slide-y:calc(100%_+_1rem)]",
        "bottom-end": "data-[position=bottom-end]:[--prism-slide-x:calc(100%_+_1rem)] data-[position=bottom-end]:[--prism-slide-y:0] data-[position=bottom-end]:[&:is([dir=rtl],[dir=rtl]_*)]:[--prism-slide-x:calc(-100%_-_1rem)]"
      }
    }
  },
  "toast": {
    "base": "relative overflow-hidden [min-height:0] box-border w-[22rem] max-w-full py-prism-3 ps-prism-4 [padding-inline-end:calc(var(--prism-space-4)_+_var(--prism-control-sm)_+_var(--prism-space-3))] border border-solid rounded-prism-lg shadow-prism-lg text-prism-sm leading-prism-normal [pointer-events:var(--prism-toast-events,_auto)] [animation:prism-scale-in_var(--prism-duration-normal)_var(--prism-easing-emphasized)] focus-visible:[outline:var(--prism-focus-ring-width)_solid_var(--prism-color-ring)] focus-visible:[outline-offset:var(--prism-focus-ring-offset)]",
    "variants": {
      "status": {
        "neutral": "data-[status=neutral]:bg-prism-neutral-bg data-[status=neutral]:text-prism-neutral-fg data-[status=neutral]:border-prism-neutral-border",
        "info": "data-[status=info]:bg-prism-info-bg data-[status=info]:text-prism-info-fg data-[status=info]:border-prism-info-border",
        "success": "data-[status=success]:bg-prism-success-bg data-[status=success]:text-prism-success-fg data-[status=success]:border-prism-success-border",
        "warning": "data-[status=warning]:bg-prism-warning-bg data-[status=warning]:text-prism-warning-fg data-[status=warning]:border-prism-warning-border",
        "danger": "data-[status=danger]:bg-prism-danger-bg data-[status=danger]:text-prism-danger-fg data-[status=danger]:border-prism-danger-border"
      }
    }
  },
  "body": {
    "base": "flex flex-wrap items-start gap-prism-3 box-border [max-height:calc(100dvh_-_2rem_-_var(--prism-space-3)_-_var(--prism-space-3)_-_2px)] [overflow-x:hidden] overflow-y-auto [padding:calc(var(--prism-focus-ring-width)_+_var(--prism-focus-ring-offset))] [margin:calc(-1_*_calc(var(--prism-focus-ring-width)_+_var(--prism-focus-ring-offset)))]",
    "variants": {}
  },
  "content": {
    "base": "flex flex-col gap-prism-1 grow [flex-basis:8rem] [min-width:0] [overflow-wrap:anywhere] min-h-(--prism-control-sm)",
    "variants": {}
  },
  "title": {
    "base": "font-prism-semibold leading-prism-tight",
    "variants": {}
  },
  "description": {
    "base": "text-inherit",
    "variants": {}
  },
  "progress": {
    "base": "absolute [inset-inline-start:0] [inset-inline-end:0] [bottom:0] h-[2px] [background:currentColor] [opacity:0.4] [transform-origin:left] [animation-name:prism-countdown] [animation-timing-function:linear] [animation-fill-mode:forwards]",
    "variants": {}
  },
  "action": {
    "base": "shrink-0 max-w-full",
    "variants": {
      "position": {
        "top-start": "data-[position=top-start]:[white-space:normal] data-[position=top-start]:[overflow-wrap:anywhere]",
        "top-center": "data-[position=top-center]:[white-space:normal] data-[position=top-center]:[overflow-wrap:anywhere]",
        "top-end": "data-[position=top-end]:[white-space:normal] data-[position=top-end]:[overflow-wrap:anywhere]",
        "bottom-start": "data-[position=bottom-start]:[white-space:normal] data-[position=bottom-start]:[overflow-wrap:anywhere]",
        "bottom-center": "data-[position=bottom-center]:[white-space:normal] data-[position=bottom-center]:[overflow-wrap:anywhere]",
        "bottom-end": "data-[position=bottom-end]:[white-space:normal] data-[position=bottom-end]:[overflow-wrap:anywhere]"
      }
    }
  },
  "close": {
    "base": "",
    "variants": {
      "position": {
        "top-start": "data-[position=top-start]:absolute data-[position=top-start]:top-prism-3 data-[position=top-start]:[inset-inline-end:var(--prism-space-4)]",
        "top-center": "data-[position=top-center]:absolute data-[position=top-center]:top-prism-3 data-[position=top-center]:[inset-inline-end:var(--prism-space-4)]",
        "top-end": "data-[position=top-end]:absolute data-[position=top-end]:top-prism-3 data-[position=top-end]:[inset-inline-end:var(--prism-space-4)]",
        "bottom-start": "data-[position=bottom-start]:absolute data-[position=bottom-start]:top-prism-3 data-[position=bottom-start]:[inset-inline-end:var(--prism-space-4)]",
        "bottom-center": "data-[position=bottom-center]:absolute data-[position=bottom-center]:top-prism-3 data-[position=bottom-center]:[inset-inline-end:var(--prism-space-4)]",
        "bottom-end": "data-[position=bottom-end]:absolute data-[position=bottom-end]:top-prism-3 data-[position=bottom-end]:[inset-inline-end:var(--prism-space-4)]"
      }
    }
  }
});

export type { ToastData, ToastOptions, ToastStore };
export { createToastStore };

type Position = "top-start" | "top-center" | "top-end" | "bottom-start" | "bottom-center" | "bottom-end";

/** The app-wide store behind `toast()` and the default `<Toaster>`. */
export const toastStore: ToastStore = createToastStore();

/** Show a toast; returns its id. `toast.dismiss(id?)` removes one or all. */
export function toast(options: ToastOptions): string {
  return toastStore.add(options);
}
toast.dismiss = (id?: string) => toastStore.dismiss(id);
toast.update = (id: string, options: Omit<ToastOptions, "id">) => toastStore.update(id, options);

const emptySnapshot = { visible: [], queued: [] };

/** Subscribe to a store's visible and queued toasts. */
export function useToasts(store: ToastStore = toastStore) {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, () => emptySnapshot);
}

/** `const { toast, dismiss, toasts } = useToast()` */
export function useToast(store: ToastStore = toastStore) {
  const { visible } = useToasts(store);
  const show = useCallback((options: ToastOptions) => store.add(options), [store]);
  const dismiss = useCallback((id?: string) => store.dismiss(id), [store]);
  return { toast: show, dismiss, toasts: visible };
}

export interface ToasterProps extends HTMLAttributes<HTMLDivElement> {
  position?: Position;
  /** Maximum toasts visible at once; the rest wait in a queue. */
  max?: number;
  /** Accessible name of the region. */
  label?: string;
  /** Accessible name of each toast's dismiss button. */
  dismissLabel?: string;
  /** Defaults to the app-wide store used by `toast()`. */
  store?: ToastStore;
}

/**
 * Renders the toasts of a store in a labelled region. Render one per app.
 * Auto-dismiss timers live here; the store only describes them as data.
 */
export const Toaster = forwardRef<HTMLDivElement, ToasterProps>(
  (
    {
      position = "bottom-end",
      max,
      label = "Notifications",
      dismissLabel = "Dismiss notification",
      store = toastStore,
      className,
      onFocus,
      ...props
    },
    ref,
  ) => {
    const { visible } = useToasts(store);
    const returnFocus = useRef<HTMLElement | null>(null);
    // Dismissed toasts stay rendered until their exit animation ends
    const [rendered, setRendered] = useState(visible);
    const [seen, setSeen] = useState(visible);
    if (seen !== visible) {
      setSeen(visible);
      setRendered(withLeaving(rendered, visible));
    }
    const onExited = useCallback(
      (id: string) => {
        const shown = store.getSnapshot().visible;
        setRendered((list) => list.filter((t) => t.id !== id || shown.some((s) => s.id === id)));
      },
      [store],
    );

    useEffect(() => {
      if (max !== undefined) store.setMax(max);
    }, [max, store]);

    // Timers as data -> real timers. Rescheduled whenever the toasts change.
    // biome-ignore lint/correctness/useExhaustiveDependencies: `visible` is the re-run trigger; store.getTimers() reads the state it snapshots
    useEffect(() => {
      const handles = store
        .getTimers()
        .map(({ id, delay }) => setTimeout(() => store.expire(id), delay));
      return () => handles.forEach(clearTimeout);
    }, [visible, store]);

    const variants = { position };
    return (
      // biome-ignore lint/a11y/useSemanticElements: <section> would change the public HTMLDivElement ref type; role="region" + aria-label is equivalent
      <div
        role="region"
        aria-label={label}
        {...props}
        ref={ref}
        data-slot="toast"
        {...variantData(variants)}
        className={slotClass(slots, "root", variants, className)}
        onFocus={(event: FocusEvent<HTMLDivElement>) => {
          onFocus?.(event);
          const from = event.relatedTarget as HTMLElement | null;
          if (!event.currentTarget.contains(from)) returnFocus.current = from;
        }}
      >
        {rendered.map((item) => (
          <ToastItem
            key={item.id}
            toast={item}
            open={visible.some((t) => t.id === item.id)}
            onExited={onExited}
            store={store}
            position={position}
            dismissLabel={dismissLabel}
            returnFocus={returnFocus}
          />
        ))}
      </div>
    );
  },
);
Toaster.displayName = "Toaster";

interface ToastItemProps {
  toast: ToastData;
  /** False once dismissed: the toast plays its exit animation, then calls onExited. */
  open: boolean;
  onExited: (id: string) => void;
  store: ToastStore;
  position: Position;
  dismissLabel: string;
  /** Where focus came from when it entered the region. */
  returnFocus: RefObject<HTMLElement | null>;
}

function ToastItem({ toast: item, open, onExited, store, position, dismissLabel, returnFocus }: ToastItemProps) {
  const variants = { position, status: item.status };
  const slot = (name: string) => ({
    "data-slot": `toast-${name}`,
    ...variantData(variants),
    className: slotClass(slots, name, variants),
  });
  const node = useRef<HTMLDivElement>(null);
  const { present, state } = usePresence(open, node);
  useEffect(() => {
    if (!present) onExited(item.id);
  }, [present, item.id, onExited]);

  const dismiss = () => {
    const el = node.current;
    if (el?.contains(document.activeElement)) {
      // Keep keyboard users in the toasts: a neighbour, else where they came from
      const neighbour = siblingToast(el);
      const target = neighbour?.querySelector<HTMLElement>("button") ?? returnFocus.current;
      target?.focus();
    }
    store.dismiss(item.id);
  };
  const escapeLayer = useRef<(() => void) | null>(null);
  const releaseEscape = () => {
    escapeLayer.current?.();
    escapeLayer.current = null;
  };
  // Release the Escape layer if the toast leaves while focused
  useEffect(
    () => () => {
      escapeLayer.current?.();
      escapeLayer.current = null;
    },
    [],
  );

  if (!present) return null;
  const countdown = Number.isFinite(item.duration) && item.duration > 0;

  return (
    <div {...slot("item")} ref={node} data-state={state}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: live region; pointer/focus handlers only pause the dismiss timer, they activate nothing */}
      <div
        // Danger is time-sensitive (assertive); everything else is polite
        role={item.status === "danger" ? "alert" : "status"}
        aria-atomic="true"
        {...slot("toast")}
        onPointerEnter={() => store.pause(item.id, "hover")}
        onPointerLeave={() => store.resume(item.id, "hover")}
        onFocus={() => {
          store.pause(item.id, "focus");
          // While focus is inside, Escape dismisses this toast as the topmost
          // layer (without closing a surrounding dialog or popover)
          escapeLayer.current ??= onDismiss({ inside: () => [], outside: false, onDismiss: dismiss });
        }}
        onBlur={(event: FocusEvent<HTMLDivElement>) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            releaseEscape();
            store.resume(item.id, "focus");
          }
        }}
      >
        <div {...slot("body")}>
          <div {...slot("content")}>
            {item.title && <div {...slot("title")}>{item.title}</div>}
            {item.description && <div {...slot("description")}>{item.description}</div>}
          </div>
          {item.action && (
            <Button
              variant="outline"
              size="sm"
              {...slot("action")}
              onClick={() => {
                item.action?.onClick?.();
                dismiss();
              }}
            >
              {item.action.label}
            </Button>
          )}
        </div>
        <IconButton variant="ghost" size="sm" aria-label={dismissLabel} {...slot("close")} onClick={dismiss}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </IconButton>
        {countdown && (
          <div
            // Restarts when an update changes the duration
            key={item.duration}
            aria-hidden="true"
            {...slot("progress")}
            style={{
              animationDuration: `${item.duration}ms`,
              animationPlayState: !open || item.pausedBy.length > 0 ? "paused" : "running",
            }}
          />
        )}
      </div>
    </div>
  );
}

/** The nearest toast that is not leaving: the next one, else the previous. */
function siblingToast(el: HTMLElement): HTMLElement | null {
  const live = (node: Element | null, step: (node: Element) => Element | null) => {
    while (node?.getAttribute("data-state") === "closed") node = step(node);
    return node as HTMLElement | null;
  };
  return (
    live(el.nextElementSibling, (n) => n.nextElementSibling) ??
    live(el.previousElementSibling, (n) => n.previousElementSibling)
  );
}
