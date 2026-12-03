import {
  COMPATIBILITY_RULES,
  DEFAULTS,
  FLAG_BY_FIELD,
  RUN_DEFAULTS,
  RUN_STEPS,
  STEPS,
} from "@defied-forge/stack-config";

/**
 * Docs blocks generated from @defied-forge/stack-config, the schema the CLI runs on.
 * Used from MDX so the prose can change freely while option lists can't drift.
 */

const code = "rounded-prism-sm bg-prism-muted px-1.5 py-0.5 font-prism-mono text-[0.85em] text-prism-fg";

/** Every stack flag with its values, hints and default. */
export function StackOptionsTable() {
  return (
    <div className="not-prose my-6 overflow-x-auto rounded-prism-lg border border-prism-border">
      <table className="w-full border-collapse text-left text-prism-sm">
        <thead className="bg-prism-bg-subtle text-prism-muted-fg">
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
              <tr key={step.field} className="border-t border-prism-border align-top">
                <td className="px-4 py-3">
                  <code className={code}>{FLAG_BY_FIELD[step.field]}</code>
                  <div className="mt-1 text-prism-xs text-prism-muted-fg">{step.description}</div>
                </td>
                <td className="px-4 py-3">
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
                <td className="px-4 py-3">
                  <code className={`${code} whitespace-nowrap`}>
                    {Array.isArray(fallback) ? fallback.join(",") : fallback}
                  </code>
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
        <thead className="bg-prism-bg-subtle text-prism-muted-fg">
          <tr>
            <th className="px-4 py-2 font-prism-medium">Flags</th>
            <th className="px-4 py-2 font-prism-medium">Effect</th>
            <th className="px-4 py-2 font-prism-medium">Default</th>
          </tr>
        </thead>
        <tbody>
          {RUN_STEPS.map((step) => (
            <tr key={step.option} className="border-t border-prism-border align-top">
              <td className="px-4 py-3">
                <code className={`${code} whitespace-nowrap`}>{step.flag}</code>{" "}
                <code className={`${code} whitespace-nowrap`}>{step.negatedFlag}</code>
              </td>
              <td className="px-4 py-3">
                {step.label}
                <div className="mt-1 text-prism-xs text-prism-muted-fg">{step.description}</div>
              </td>
              <td className="px-4 py-3">
                <code className={`${code} whitespace-nowrap`}>
                  {RUN_DEFAULTS[step.option] ? step.flag : step.negatedFlag}
                </code>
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
