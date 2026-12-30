import {
  COMPATIBILITY_RULES,
  DEFAULTS,
  FLAG_BY_FIELD,
  RUN_DEFAULTS,
  RUN_STEPS,
  STEPS,
} from "@defied-forge/stack-config";
import { Fragment } from "react";

/**
 * Docs blocks generated from @defied-forge/stack-config, the schema the CLI runs on.
 * Used from MDX so the prose can change freely while option lists can't drift.
 */

const code =
  "rounded-prism-sm bg-prism-muted px-1.5 py-0.5 font-prism-mono text-[0.85em] text-prism-fg whitespace-nowrap";

/** On a phone each row is a block, its cells one under the other: three columns don't fit, and the headers are hidden. */
const cell = "block px-4 py-1.5 sm:table-cell sm:py-3";

/** A default as you would type it; a comma list can break after a comma, never inside a value. */
function DefaultValue({ parts }: Readonly<{ parts: readonly string[] }>) {
  return (
    <code className={code.replace("whitespace-nowrap", "box-decoration-clone")}>
      {parts.map((part, index) => (
        <Fragment key={part}>
          <span className="whitespace-nowrap">
            {part}
            {index < parts.length - 1 ? "," : null}
          </span>
          <wbr />
        </Fragment>
      ))}
    </code>
  );
}

/** Every stack flag with its values, hints and default. */
export function StackOptionsTable() {
  return (
    <div className="not-prose my-6 overflow-x-auto rounded-prism-lg border border-prism-border">
      <table className="w-full border-collapse text-left text-prism-sm">
        <thead className="bg-prism-bg-subtle text-prism-muted-fg hidden sm:table-header-group">
          <tr>
            <th className="px-4 py-2 font-prism-medium">Flag</th>
            <th className="px-4 py-2 font-prism-medium">Values</th>
            <th className="px-4 py-2 font-prism-medium">Default</th>
          </tr>
        </thead>
        <tbody>
          {STEPS.map((step) => {
            const fallback = DEFAULTS[step.field];
            return (
              <tr
                key={step.field}
                className="block border-t border-prism-border py-2 align-top first:border-t-0 sm:table-row sm:first:border-t"
              >
                <td className={cell}>
                  <code className={code}>{FLAG_BY_FIELD[step.field]}</code>
                  <div className="mt-1 text-prism-xs text-prism-muted-fg">{step.description}</div>
                </td>
                <td className={cell}>
                  <ul className="flex flex-col gap-1">
                    {step.choices.map((choice) => (
                      <li key={choice.value}>
                        <code className={code}>{choice.value}</code>{" "}
                        <span className="text-prism-muted-fg">{choice.hint}</span>
                      </li>
                    ))}
                    {step.multiple ? (
                      <li>
                        <code className={code}>none</code>{" "}
                        <span className="text-prism-muted-fg">No addons. Otherwise comma-separate them.</span>
                      </li>
                    ) : null}
                  </ul>
                </td>
                <td className={cell}>
                  <span className="mr-2 text-prism-muted-fg sm:hidden">Default</span>
                  <DefaultValue parts={Array.isArray(fallback) ? fallback : [String(fallback)]} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Run options (git, install): flag pairs and the default the CLI applies when the wizard doesn't ask. */
export function RunOptionsTable() {
  return (
    <div className="not-prose my-6 overflow-x-auto rounded-prism-lg border border-prism-border">
      <table className="w-full border-collapse text-left text-prism-sm">
        <thead className="bg-prism-bg-subtle text-prism-muted-fg hidden sm:table-header-group">
          <tr>
            <th className="px-4 py-2 font-prism-medium">Flags</th>
            <th className="px-4 py-2 font-prism-medium">Effect</th>
            <th className="px-4 py-2 font-prism-medium">Default</th>
          </tr>
        </thead>
        <tbody>
          {RUN_STEPS.map((step) => (
            <tr
              key={step.option}
              className="block border-t border-prism-border py-2 align-top first:border-t-0 sm:table-row sm:first:border-t"
            >
              <td className={cell}>
                <code className={code}>{step.flag}</code> <code className={code}>{step.negatedFlag}</code>
              </td>
              <td className={cell}>
                {step.label}
                <div className="mt-1 text-prism-xs text-prism-muted-fg">{step.description}</div>
              </td>
              <td className={cell}>
                <span className="mr-2 text-prism-muted-fg sm:hidden">Default</span>
                <code className={code}>{RUN_DEFAULTS[step.option] ? step.flag : step.negatedFlag}</code>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Cross-field rules, exactly as the CLI and the builder enforce them. */
export function CompatibilityRules() {
  return (
    <ul className="not-prose my-6 flex flex-col gap-3">
      {COMPATIBILITY_RULES.map((rule) => (
        <li key={rule.summary} className="rounded-prism-lg border border-prism-border p-4">
          <code className={code}>{rule.summary}</code>
          <p className="mt-2 text-prism-sm text-prism-muted-fg">{rule.message}</p>
        </li>
      ))}
    </ul>
  );
}
