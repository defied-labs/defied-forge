/** Generators for url-state.property.test.ts: seeded PRNG, the enumerated config space, hostile query vocabulary. */
import {
  ADDONS,
  AUTHS,
  BACKENDS,
  type ConfigField,
  configFromSearchParams,
  DATABASES,
  LAYOUTS,
  LINTERS,
  PACKAGE_MANAGERS,
  type ProjectConfig,
  projectConfigSchema,
  projectNameSchema,
  type RunOptions,
  type SearchParamsLike,
  searchParamsFromConfig,
  UI_LIBRARIES,
  type UrlState,
} from "../src";

// ---------------------------------------------------------------------------------------------------------------
// Seeded PRNG and small helpers
// ---------------------------------------------------------------------------------------------------------------

/** mulberry32: 32-bit state, good enough for test input, identical on every platform. */
export function makeRng(seed: number) {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number): number => Math.floor(next() * n);
  const pick = <T>(items: readonly T[]): T => items[int(items.length)] as T;
  const chance = (p: number): boolean => next() < p;
  const shuffle = <T>(items: readonly T[]): T[] => {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = int(i + 1);
      [out[i], out[j]] = [out[j] as T, out[i] as T];
    }
    return out;
  };
  return { next, int, pick, chance, shuffle };
}
export type Rng = ReturnType<typeof makeRng>;

/** Key-sorted JSON: deep equality that doesn't care about property order, cheap enough for thousands of cases. */
export const canon = (value: unknown): string =>
  JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item,
  );

/** The first few violations of `check` over `items` (empty = property holds). */
export function violations<T>(items: readonly T[], check: (item: T, index: number) => string | undefined): string[] {
  const found: string[] = [];
  items.forEach((item, index) => {
    const problem = check(item, index);
    if (problem !== undefined && found.length < 5) found.push(problem);
  });
  return found;
}

export const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
export const show = (value: unknown): string => JSON.stringify(value)?.slice(0, 400) ?? "undefined";

export function subsets<T>(items: readonly T[]): T[][] {
  return range(1 << items.length).map((mask) => items.filter((_, i) => (mask & (1 << i)) !== 0));
}

// ---------------------------------------------------------------------------------------------------------------
// The finite space: every config the schema accepts
// ---------------------------------------------------------------------------------------------------------------

export type Candidate = Record<string, unknown>;

export const ALL_CANDIDATES: Candidate[] = LAYOUTS.flatMap((layout) =>
  BACKENDS.flatMap((backend) =>
    UI_LIBRARIES.flatMap((ui) =>
      DATABASES.flatMap((database) =>
        AUTHS.flatMap((auth) =>
          subsets(ADDONS).flatMap((addons) =>
            LINTERS.flatMap((lint) =>
              PACKAGE_MANAGERS.map(
                (packageManager): Candidate => ({
                  name: "shop",
                  layout,
                  backend,
                  ui,
                  database,
                  auth,
                  addons,
                  lint,
                  packageManager,
                }),
              ),
            ),
          ),
        ),
      ),
    ),
  ),
);

export const VALID: ProjectConfig[] = ALL_CANDIDATES.flatMap((candidate) => {
  const parsed = projectConfigSchema.safeParse(candidate);
  return parsed.success ? [parsed.data] : [];
});

export const RUN_COMBOS: RunOptions[] = [false, true].flatMap((git) =>
  [false, true].map((install) => ({ git, install })),
);

export const parse = (entries: readonly (readonly [string, string])[]): UrlState =>
  configFromSearchParams(new URLSearchParams(entries.map(([key, value]): [string, string] => [key, value])));

// ---------------------------------------------------------------------------------------------------------------
// Vocabulary for hostile queries
// ---------------------------------------------------------------------------------------------------------------

export const KNOWN_KEYS = [
  "name",
  "layout",
  "backend",
  "ui",
  "db",
  "auth",
  "addons",
  "lint",
  "pm",
  "git",
  "install",
] as const;
export type Key = (typeof KNOWN_KEYS)[number];
export type Entry = readonly [string, string];
export type Query = readonly Entry[];

export const FIELD_OF_KEY: Readonly<Record<Exclude<Key, "name" | "git" | "install">, ConfigField>> = {
  layout: "layout",
  backend: "backend",
  ui: "ui",
  db: "database",
  auth: "auth",
  addons: "addons",
  lint: "lint",
  pm: "packageManager",
};

export const UNKNOWN_KEYS = [
  "utm_source",
  "ref",
  "DB",
  "Db",
  "db ",
  " db",
  "",
  "__proto__",
  "constructor",
  "toString",
  "hasOwnProperty",
  "valueOf",
  "layout[]",
  "LAYOUT",
  "git ",
  "pm\n",
  "install=",
  "a=b",
  "%",
  "\u043a\u043b\u044e\u0447",
  "\u540d\u524d",
  "name\u0000",
  "\u{1f600}",
];

export const VALID_VALUES: Readonly<Record<Key, readonly string[]>> = {
  name: ["shop", "my-app", "a", "x.y_z-1", "0day", "a".repeat(214), "a..b", "com10", "con-x"],
  layout: LAYOUTS,
  backend: BACKENDS,
  ui: UI_LIBRARIES,
  db: DATABASES,
  auth: AUTHS,
  addons: ["none", ...subsets(ADDONS).flatMap((list) => (list.length > 0 ? [list.join(",")] : []))],
  lint: LINTERS,
  pm: PACKAGE_MANAGERS,
  git: ["true", "false"],
  install: ["true", "false"],
};

/** Values every key must refuse, whatever the other options are. */
export const INVALID_VALUES: Readonly<Record<Key, readonly string[]>> = {
  name: [
    "",
    "../etc",
    "UPPER",
    "-lead",
    "_lead",
    ".lead",
    "a b",
    "nul",
    "con.txt",
    "node_modules",
    "a.",
    "a;rm",
    "$(id)",
    "a".repeat(215),
  ],
  layout: ["", "x", "SINGLE", " single", "single ", "single,", "single,turborepo", "mono"],
  backend: ["", "express", "Next", "next\n", "next,hono", "$(id)"],
  ui: ["", "mui", "Prism", "prism ", "prism,shadcn"],
  db: ["", "mysql", "NONE", "none ", "postgres", "`id`"],
  auth: ["", "oauth", "Better-Auth", "better-auth,", "none;ls"],
  addons: [
    "",
    ",",
    "docker,",
    ",docker",
    "docker,,vitest",
    "docker,docker",
    "Docker",
    "none,docker",
    "x",
    "docker;vitest",
  ],
  lint: ["", "prettier", "Biome", "biome ", "eslint,biome"],
  pm: ["", "yarn", "PNPM", "pnpm ", "pnpm|sh", "npm&&ls"],
  git: ["", "yes", "TRUE", "1", " true", "true ", "false,", "on", "true,true"],
  install: ["", "no", "False", "0", "true\n", "off", "$(true)"],
};

/** Independent statement of what each key accepts (the CLI's flag grammar), to check generators against. */
export function acceptsValue(key: Key, raw: string): boolean {
  if (key === "name") return projectNameSchema.safeParse(raw).success;
  if (key === "git" || key === "install") return raw === "true" || raw === "false";
  if (key === "addons") {
    if (raw.trim() === "none") return true;
    const items = raw.split(",").map((item) => item.trim());
    return items.every((item) => (ADDONS as readonly string[]).includes(item)) && new Set(items).size === items.length;
  }
  return VALID_VALUES[key].includes(raw);
}

export const WORDS = [
  ...new Set(KNOWN_KEYS.flatMap((key) => VALID_VALUES[key].slice(0, 12))),
  "github-actions",
  "pnpm",
  "x",
];
export const SHELL = [
  ";",
  "|",
  "&",
  "$",
  "`",
  "(",
  ")",
  "<",
  ">",
  '"',
  "'",
  "\\",
  "\n",
  "\r",
  "\t",
  "*",
  "?",
  "{",
  "}",
  "[",
  "]",
];
export const SHELL_WORDS = [
  "&&",
  "||",
  ";;",
  "$(id)",
  "\u0024{IFS}",
  "`id`",
  "../",
  "..\\",
  "\u0000",
  "<script>",
  "%00",
  "%0a",
  "--",
];
export const UNICODE = [
  "\u00e9",
  "\u00df",
  "\u0130",
  "\u0131",
  "\u200b",
  "\u202e",
  "\ufeff",
  "\u00a0",
  "\u65e5\u672c",
  "\u{1f600}",
  "\ud83d",
  "\udc00",
  "\u001b[31m",
  "\u2028",
  "\u2029",
  "\uff24\uff22",
  "\u212a",
];
export const BOOLISH = [
  "TRUE",
  "FALSE",
  "True",
  "1",
  "0",
  "yes",
  "no",
  "on",
  "off",
  "t",
  "y",
  "",
  " ",
  "true,false",
  "null",
];

export const NEAR_MISSES: readonly ((value: string) => string)[] = [
  (v) => v.toUpperCase(),
  (v) => (v[0]?.toUpperCase() ?? "") + v.slice(1),
  (v) => ` ${v}`,
  (v) => `${v} `,
  (v) => `\t${v}\n`,
  (v) => `${v},`,
  (v) => `,${v}`,
  (v) => `${v},${v}`,
  (v) => `${v},,${v}`,
  (v) => v.slice(0, -1),
  (v) => `${v}x`,
  (v) => v.repeat(3),
  (v) => `"${v}"`,
  (v) => `${v}\u0000`,
  (v) => `${v}\u00a0`,
  (v) => `${v};id`,
  (v) => v.replace(/-/g, "_"),
  (v) => `${v}%`,
  (v) => `${v}\u{1f600}`,
];

export function joinTokens(rng: Rng, pool: readonly string[]): string {
  return range(1 + rng.int(10))
    .map(() => rng.pick(pool))
    .join(rng.chance(0.3) ? "," : "");
}

export function garbageValue(rng: Rng, key: string): string {
  const valid = rng.pick((KNOWN_KEYS as readonly string[]).includes(key) ? VALID_VALUES[key as Key] : WORDS);
  const roll = rng.next();
  if (roll < 0.28) return valid;
  if (roll < 0.5) return rng.pick(NEAR_MISSES)(valid);
  if (roll < 0.54) return "";
  if (roll < 0.66) return joinTokens(rng, [...WORDS, ...SHELL, ...SHELL_WORDS, ...UNICODE]);
  if (roll < 0.71)
    return range(1 + rng.int(20))
      .map(() => String.fromCharCode(rng.chance(0.8) ? rng.int(0x20) : 0x7f + rng.int(0x21)))
      .join("");
  if (roll < 0.74) return rng.pick(WORDS).repeat(50 + rng.int(3000));
  if (roll < 0.86)
    return rng.chance(0.5)
      ? valid + rng.pick([...SHELL, ...SHELL_WORDS])
      : rng.pick([...SHELL, ...SHELL_WORDS]) + valid;
  if (roll < 0.91) return rng.pick(BOOLISH);
  return range(1 + rng.int(30))
    .map(() => String.fromCharCode(rng.int(0x10000)))
    .join("");
}

/** A full valid link, with a rule-breaking pair now and then so reconciling is exercised. */
export function conflictingBase(rng: Rng): [string, string][] {
  const overrides: Record<string, string> = {};
  if (rng.chance(0.3)) Object.assign(overrides, { layout: "single", backend: "nestjs" });
  if (rng.chance(0.3)) Object.assign(overrides, { db: "none", auth: "better-auth" });
  const entries = [...searchParamsFromConfig(rng.pick(VALID), rng.pick(RUN_COMBOS))];
  return entries.map(([key, value]): [string, string] => [key, overrides[key] ?? value]);
}

export function garbageQuery(rng: Rng): Query {
  const entries: [string, string][] = rng.chance(0.45) ? conflictingBase(rng) : [];
  for (const entry of entries) if (rng.chance(0.15)) entry[1] = garbageValue(rng, entry[0]);
  for (let i = rng.int(8); i > 0; i--) {
    const key =
      rng.chance(0.2) && entries.length > 0
        ? rng.pick(entries)[0]
        : rng.chance(0.75)
          ? rng.pick(KNOWN_KEYS)
          : rng.pick(UNKNOWN_KEYS);
    entries.push([key, garbageValue(rng, key)]);
  }
  return rng.chance(0.5) ? rng.shuffle(entries) : entries;
}

/** What the CLI reads: raw strings, no URL normalisation (lone surrogates survive), like Next's search params. */
export const rawParams = (query: Query): SearchParamsLike => ({
  getAll: (key) => query.filter(([k]) => k === key).map(([, value]) => value),
});

export type GarbageCase = Readonly<{ query: Query; viaUrl: UrlState; viaRaw: UrlState }>;
export let cachedCases: readonly GarbageCase[] | undefined;
export const GARBAGE_COUNT = 3000;

/** Built once, shared by the properties below: the same 3000 hostile queries (seed 0xC0FFEE). */
export function garbageCases(): readonly GarbageCase[] {
  if (cachedCases === undefined) {
    const rng = makeRng(0xc0ffee);
    cachedCases = range(GARBAGE_COUNT).map(() => {
      const query = garbageQuery(rng);
      return { query, viaUrl: parse(query), viaRaw: configFromSearchParams(rawParams(query)) };
    });
  }
  return cachedCases;
}
export const results = (c: GarbageCase): [string, UrlState][] => [
  ["url", c.viaUrl],
  ["raw", c.viaRaw],
];

export const FALLBACK = "The link's options don't fit together; using the defaults.";
