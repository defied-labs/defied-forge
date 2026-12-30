import { isScalar, LineCounter, parseDocument, visit } from "yaml";

/**
 * The rules every GitHub workflow of this repository follows, checked on the parsed YAML: per step, so a setting on
 * one step, in a comment or in another job never stands in for a missing one (counting regexes let that through).
 */
type Inputs = Readonly<Record<string, string>>;
type Job = Readonly<{ permissions?: unknown }>;
type Step = Readonly<{ uses: unknown; with?: Readonly<Record<string, unknown>> | string | null }>;
type Rule = (inputs: Inputs, job: Job) => string | undefined;

const needs =
  (input: string, value: string): Rule =>
  (inputs) =>
    inputs[input] === value ? undefined : `needs ${input}: ${value}`;
const nothing: Rule = () => undefined;

/** The job's own permissions block: one inherited from the workflow would let every job keep its credentials. */
const pushes = ({ permissions }: Job) =>
  typeof permissions === "object" &&
  permissions !== null &&
  "contents" in permissions &&
  permissions.contents === "write";

/**
 * Every action the workflows may use. One that isn't here (or is spelled in another case) fails, so adding an action
 * means looking up what it caches and which credentials it leaves behind. actions/cache is out on purpose:
 * a cache is restored before anything is verified, and written by jobs that run third-party code.
 */
const RULES: ReadonlyMap<string, Rule> = new Map([
  // Checkout leaves the job's token in .git/config for every later step, third-party installs included.
  [
    "actions/checkout",
    (inputs, job) =>
      pushes(job) || inputs["persist-credentials"] === "false"
        ? undefined
        : "needs persist-credentials: false (only a job with its own contents: write keeps it)",
  ],
  // setup-node >= 5 can turn its cache on by itself from package.json.
  ["actions/setup-node", needs("package-manager-cache", "false")],
  // setup-bun caches (and then runs) its own binary unless told not to.
  ["oven-sh/setup-bun", needs("no-cache", "true")],
  ["pnpm/action-setup", nothing],
  ["actions/upload-artifact", nothing],
  ["actions/download-artifact", nothing],
]);

/** A step's inputs as GitHub reads them: names in any case, values as text. */
const inputsOf = (step: Step): Inputs =>
  Object.fromEntries(Object.entries(step.with ?? {}).map(([name, value]) => [name.toLowerCase(), String(value)]));

/** Everything with `uses:` in a job, at any depth: its steps, those in a `parallel:` group, and a job calling a workflow. */
function stepsIn(node: unknown): Step[] {
  if (typeof node !== "object" || node === null) return [];
  return [...("uses" in node ? [node as Step] : []), ...Object.values(node).flatMap(stepsIn)];
}

function stepProblems(id: string, job: Job, step: Step): string[] {
  const action = String(step.uses).split("@")[0] ?? "";
  const rule = RULES.get(action);
  if (!rule) return [`${id}: ${action} has no rule: check what it caches and keeps, then add it to workflow-rules.ts`];
  if (typeof step.with === "string") return [`${id}: ${action} must list its inputs, not take one expression`];
  const inputs = inputsOf(step);
  return [(inputs.cache ?? "false") !== "false" ? "must not set cache" : undefined, rule(inputs, job)]
    .filter((problem) => problem !== undefined)
    .map((problem) => `${id}: ${action} ${problem}`);
}

/**
 * A tag can be moved to other code; a commit can't. The comment is what Dependabot updates and a reviewer reads; it is
 * read from the text, since YAML also gives a value the deeper-indented comment on the line below it.
 */
function pinProblems(text: string, doc: ReturnType<typeof parseDocument>, lines: LineCounter): string[] {
  const problems: string[] = [];
  visit(doc, {
    Pair(_key, { key, value }) {
      if (!isScalar(key) || key.value !== "uses") return;
      const pinned =
        isScalar(value) &&
        /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(String(value.value)) &&
        /^[ \t]+# v\d+\.\d+\.\d+\r?(?:\n|$)/.test(text.slice(value.range?.[1]));
      if (!pinned) {
        const { line } = lines.linePos(key.range?.[0] ?? 0);
        problems.push(`line ${line}: pin the action to a 40-character commit, with "# vX.Y.Z" after it`);
      }
    },
  });
  return problems;
}

/**
 * The workflow's own permissions, which every job without a block inherits: declared (or the repository's default
 * applies, which can be read-write) and without any write.
 */
function grantsNoWrite(permissions: unknown): boolean {
  if (typeof permissions !== "object" || permissions === null) return permissions === "read-all";
  return Object.values(permissions).every((level) => level === "read" || level === "none");
}

/** What breaks the rules in one workflow file, one line per problem; empty when it follows them all. */
export function workflowProblems(text: string): string[] {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines });
  if (doc.errors.length > 0) return doc.errors.map((error) => error.message);
  const workflow = doc.toJS() as { permissions?: unknown; jobs?: Record<string, Job> } | null;
  const jobs = Object.entries(workflow?.jobs ?? {});
  if (jobs.length === 0) return ["no jobs"];
  return [
    ...(grantsNoWrite(workflow?.permissions)
      ? []
      : ["the workflow needs a top-level permissions block that grants no write (a job adds its own)"]),
    ...pinProblems(text, doc, lines),
    ...jobs.flatMap(([id, job]) => stepsIn(job).flatMap((step) => stepProblems(id, job, step))),
  ];
}
