"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, ButtonIcon, toast } from "@/components/ui";

export type CommandBoxProps = Readonly<{
  command: string;
  /** Accessible name for the region, e.g. "Install command". */
  label?: string;
  /** Wrap long commands onto several lines instead of scrolling (narrow columns, generated commands). */
  wrap?: boolean;
  className?: string;
}>;

/** `$ command` with a copy button. The command is selectable text, so copying works without JS too. */
export function CommandBox({ command, label = "Command", wrap = false, className = "" }: CommandBoxProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
    } catch {
      // Clipboard can be blocked (permissions, insecure origin): say so instead of pretending.
      toast({
        status: "danger",
        title: "Couldn't copy",
        description: "Select the command and copy it manually.",
      });
    }
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a command and its copy button, not a form: <fieldset> would add form semantics and default borders/margins.
    <div
      role="group"
      aria-label={label}
      // Wrapped boxes sit in columns as wide as their parent (the builder's sidebar, a phone): a container, so the copy
      // button drops its text when the box itself is narrow. Not unwrapped ones: they take their width from the command.
      className={`flex min-w-0 gap-3 rounded-prism-lg border border-prism-border bg-prism-secondary py-1.5 pr-1.5 pl-4 ${wrap ? "@container items-start" : "items-center"} ${className}`}
    >
      <code
        // Focusable when it can scroll, so keyboard users can reach the end of long commands.
        tabIndex={wrap ? undefined : 0}
        className={`min-w-0 flex-1 font-prism-mono text-prism-sm text-prism-fg ${
          // Wrapped: "$" keeps its own column, so a first segment too wide to sit next to it can't leave it alone on a line.
          wrap ? "flex py-1.5 leading-prism-normal" : "overflow-x-auto whitespace-nowrap scrollbar-thin"
        }`}
      >
        <span aria-hidden="true" className="mr-2 shrink-0 select-none text-prism-muted-fg">
          $
        </span>
        <span data-slot="command" className={wrap ? "min-w-0" : undefined}>
          {wrap
            ? // Break between "--flag value" pairs (browsers would also break after "-"); inside one only when it is wider
              // than the whole line ("pnpm dlx @defied/forge-cli create my-app" in a narrow column), never past the box.
              commandSegments(command).map((segment, index) => (
                <span key={segment}>
                  {index > 0 ? " " : null}
                  <span className="inline-block max-w-full wrap-anywhere">
                    {wordsOf(segment).map(({ key, word }, wordIndex) => (
                      <span key={key}>
                        {wordIndex > 0 ? " " : null}
                        <span className={canStayWhole(word) ? "whitespace-nowrap" : undefined}>
                          {word.split(",").map((part, partIndex, parts) => (
                            <span key={part}>
                              {part}
                              {partIndex < parts.length - 1 ? (
                                <>
                                  ,
                                  <wbr />
                                </>
                              ) : null}
                            </span>
                          ))}
                        </span>
                      </span>
                    ))}
                  </span>
                </span>
              ))
            : command}
        </span>
      </code>
      <Button
        variant="ghost"
        size="sm"
        onClick={copy}
        aria-label={copied ? "Copied" : `Copy: ${command}`}
        className="flex items-center"
      >
        <ButtonIcon className="flex items-center">{copied ? <Check /> : <Copy />}</ButtonIcon>
        {/* The accessible name is the aria-label above, so hiding the text changes nothing for screen readers. */}
        <span className={wrap ? "hidden @2xs:inline" : undefined}>{copied ? "Copied" : "Copy"}</span>
      </Button>
      <span role="status" className="sr-only">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </div>
  );
}

/** The words with a key each: a project can be named like another word of the command ("create create"). */
const wordsOf = (segment: string) => segment.split(" ").map((word, position) => ({ key: `${position}-${word}`, word }));

/** A word (or each part of a comma list) that fits the narrowest box; a longer one, a project name, may break anywhere. */
const canStayWhole = (word: string) => word.split(",").every((part) => part.length <= 20);

/**
 * Splits before each flag, except npx's own "--yes", which would leave "npx" alone on its line.
 * "npx @defied/forge-cli create a --db none --pm npm" -> ["npx @defied/forge-cli create a", "--db none", "--pm npm"].
 */
export function commandSegments(command: string): string[] {
  return command.split(/(?<!^npx) (?=--)/);
}
