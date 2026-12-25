import { describe, expect, it } from "vitest";
import {
  ADDONS,
  AUTHS,
  BACKENDS,
  buildCreateCommand,
  CLI_PACKAGE,
  COMPATIBILITY_RULES,
  configFromSearchParams,
  DATABASES,
  DEFAULT_PROJECT_NAME,
  DEFAULTS,
  LAYOUTS,
  LINTERS,
  PACKAGE_MANAGERS,
  type ProjectConfig,
  projectConfigSchema,
  projectNameSchema,
  RUN_DEFAULTS,
  RUN_OPTIONS,
  RUNNER,
  searchParamsFromConfig,
  UI_LIBRARIES,
  type UrlState,
} from "../src";
import {
  ALL_CANDIDATES,
  acceptsValue,
  canon,
  type Entry,
  FALLBACK,
  FIELD_OF_KEY,
  GARBAGE_COUNT,
  garbageCases,
  garbageValue,
  INVALID_VALUES,
  type Key,
  KNOWN_KEYS,
  makeRng,
  parse,
  type Rng,
  RUN_COMBOS,
  range,
  results,
  show,
  UNKNOWN_KEYS,
  VALID,
  VALID_VALUES,
  violations,
} from "./url-state.generators";

/**
 * Property tests for url-state.ts without a property-testing library: the finite spaces (every config the schema
 * accepts) are enumerated, the infinite ones (hostile queries) come from a seeded PRNG, so a failure reproduces
 * with the same seed. Failures are collected so the counterexample is in the assertion message.
 */

// ---------------------------------------------------------------------------------------------------------------
// The generators themselves (so a rotted generator can't make the properties pass vacuously)
// ---------------------------------------------------------------------------------------------------------------

describe("generators", () => {
  it("enumerates exactly the 7200 configs the schema accepts, out of 10368 combinations", () => {
    expect(ALL_CANDIDATES).toHaveLength(10368);
    expect(VALID).toHaveLength(7200);
  });

  it("keeps VALID_VALUES valid, INVALID_VALUES invalid and unknown keys unknown", () => {
    const wrong = KNOWN_KEYS.flatMap((key) => [
      ...VALID_VALUES[key]
        .filter((value) => !acceptsValue(key, value))
        .map((value) => `${key}=${show(value)} should be valid`),
      ...INVALID_VALUES[key]
        .filter((value) => acceptsValue(key, value))
        .map((value) => `${key}=${show(value)} should be invalid`),
    ]);
    expect(wrong).toEqual([]);
    expect(UNKNOWN_KEYS.filter((key) => (KNOWN_KEYS as readonly string[]).includes(key))).toEqual([]);
  });

  it("reaches every outcome the reader has: clean links, each kind of report, moved options", () => {
    const all = garbageCases().map((c) => c.viaUrl);
    const count = (test: (state: UrlState) => boolean) => all.filter(test).length;
    const has = (pattern: RegExp) => (state: UrlState) => state.ignored.some((entry) => pattern.test(entry));
    expect(count((s) => s.ignored.length === 0)).toBeGreaterThan(GARBAGE_COUNT * 0.02);
    expect(count(has(/twice or more/))).toBeGreaterThan(100);
    expect(count(has(/isn't an option/))).toBeGreaterThan(300);
    expect(count(has(/isn't a valid project name/))).toBeGreaterThan(100);
    expect(count(has(/isn't true or false/))).toBeGreaterThan(100);
    expect(count(has(/can't be used here/))).toBeGreaterThan(30);
    expect(count((s) => s.ignored.length >= 4)).toBeGreaterThan(100);
    expect(count((s) => s.config.name !== DEFAULT_PROJECT_NAME)).toBeGreaterThan(300);
    expect(count((s) => s.config.addons.length === 0)).toBeGreaterThan(30);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 1. Round trip
// ---------------------------------------------------------------------------------------------------------------

describe("round trip", () => {
  it("reads back every config the schema accepts, with every run option combination (7200 x 4), also via a string", () => {
    const found = violations(
      VALID.flatMap((config) => RUN_COMBOS.map((run) => ({ config, run }))),
      ({ config, run }) => {
        const params = searchParamsFromConfig(config, run);
        const expected = canon({ config, run, ignored: [] });
        const direct = canon(configFromSearchParams(params));
        const viaString = canon(configFromSearchParams(new URLSearchParams(params.toString())));
        return direct === expected && viaString === expected
          ? undefined
          : `${show({ config, run })} -> ${direct} / ${viaString}`;
      },
    );
    expect(found).toEqual([]);
  }, 60_000); // 28,800 round trips: ~1.6s locally, over 5s on CI runners under turbo's parallel tasks.

  it("accepts a config exactly when the schema does: the other 1584 combinations throw", () => {
    const found = violations(ALL_CANDIDATES, (candidate) => {
      const accepted = projectConfigSchema.safeParse(candidate).success;
      try {
        searchParamsFromConfig(candidate as ProjectConfig);
        return accepted ? undefined : `${show(candidate)} was written although the schema rejects it`;
      } catch {
        return accepted ? `${show(candidate)} threw although the schema accepts it` : undefined;
      }
    });
    expect(found).toEqual([]);
  });

  it("keeps the order of addons the config has, whatever it is (every ordered selection)", () => {
    const orders = (items: readonly string[]): string[][] => [
      [],
      ...items.flatMap((item, i) =>
        orders([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
      ),
    ];
    const selections = orders(ADDONS).filter(
      (list, i, all) => all.findIndex((other) => canon(other) === canon(list)) === i,
    );
    expect(selections).toHaveLength(65);
    const found = violations(selections, (addons) => {
      const config = { ...VALID[0], addons } as ProjectConfig;
      const back = configFromSearchParams(searchParamsFromConfig(config));
      return canon(back) === canon({ config, run: RUN_DEFAULTS, ignored: [] })
        ? undefined
        : `${show(addons)} -> ${show(back)}`;
    });
    expect(found).toEqual([]);
  });

  it("keeps every valid project name, including the longest (214) and awkward ones, and refuses the invalid", () => {
    const rng = makeRng(11);
    const first = "abcdefghijklmnopqrstuvwxyz0123456789";
    const rest = `${first}._-`;
    const names = [
      ...VALID_VALUES.name,
      ...INVALID_VALUES.name,
      ...range(1500).map(() => {
        const alphabet = rng.chance(0.15) ? `${rest}A /\\:~` : rest;
        const length = rng.chance(0.05) ? 200 + rng.int(20) : 1 + rng.int(12);
        return (
          rng.pick([...first]) +
          range(length - 1)
            .map(() => rng.pick([...alphabet]))
            .join("")
        );
      }),
      ...["con", "prn", "aux", "nul", "com1", "lpt9", "con.txt", "nul.", "favicon.ico", ".", "..", "-", "a."],
    ];
    const found = violations(names, (name) => {
      const state = parse([["name", name]]);
      const valid = projectNameSchema.safeParse(name).success;
      const ok = valid
        ? state.config.name === name && state.ignored.length === 0
        : state.config.name === DEFAULT_PROJECT_NAME &&
          state.ignored.length === 1 &&
          state.ignored[0]?.startsWith("name: ") === true;
      return ok ? undefined : `${show(name)} -> ${show(state)}`;
    });
    expect(found).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 2 + 3. Hostile queries: always a valid config, safe reports, safe command
// ---------------------------------------------------------------------------------------------------------------

describe("hostile queries (3000 seeded cases, read as URLSearchParams and as raw strings)", () => {
  it("never throw and always give a config the schema accepts and run options that are booleans", () => {
    const found = violations(garbageCases(), (c) =>
      results(c)
        .map(([via, state]) => {
          const parsed = projectConfigSchema.safeParse(state.config);
          const run = state.run as Record<string, unknown>;
          const runOk =
            canon(Object.keys(run).sort()) === canon([...RUN_OPTIONS].sort()) &&
            RUN_OPTIONS.every((o) => typeof run[o] === "boolean");
          return parsed.success && runOk && Array.isArray(state.ignored)
            ? undefined
            : `${via} ${show(c.query)} -> ${show(state)}`;
        })
        .find((problem) => problem !== undefined),
    );
    expect(found).toEqual([]);
  });

  it("report each problem as one short printable sentence that starts with its key", () => {
    const found = violations(garbageCases(), (c) =>
      results(c)
        .flatMap(([via, state]) => state.ignored.map((entry) => ({ via, entry })))
        .map(({ via, entry }) => {
          const startsWithKey = KNOWN_KEYS.some((key) => entry.startsWith(`${key}: `)) || entry === FALLBACK;
          const printable = /^[\x20-\x7e]*$/.test(entry) && !/[<>`$|&\\]/.test(entry);
          return startsWithKey && printable && entry.length < 200
            ? undefined
            : `${via} ${show(c.query)} -> ${show(entry)}`;
        })
        .find((problem) => problem !== undefined),
    );
    expect(found).toEqual([]);
  });

  it("quote what they echo: at most 40 characters of letters, digits and . , @ / - space ?", () => {
    const found = violations(garbageCases(), (c) =>
      results(c)
        .flatMap(([via, state]) => state.ignored.map((entry) => ({ via, entry })))
        .map(({ via, entry }) => {
          const quoted = [...entry.matchAll(/"([^"]*)"/g)].map((match) => match[1] ?? "");
          const safe = quoted.every((text) => /^[\w.,@/ ?-]{0,40}(?:\.\.\.)?$/.test(text));
          return safe ? undefined : `${via} ${show(c.query)} -> ${show(entry)}`;
        })
        .find((problem) => problem !== undefined),
    );
    expect(found).toEqual([]);
  });

  it("report each key at most once (a field is either refused or moved, never both)", () => {
    const found = violations(garbageCases(), (c) => {
      const keys = c.viaUrl.ignored.map((entry) => entry.split(": ")[0]);
      return new Set(keys).size === keys.length ? undefined : `${show(c.query)} -> ${show(c.viaUrl.ignored)}`;
    });
    expect(found).toEqual([]);
  });

  it("never give a name that starts with '-' or '.' or holds a path separator or whitespace", () => {
    const found = violations(garbageCases(), (c) =>
      /^[a-z0-9][a-z0-9._-]{0,213}$/.test(c.viaUrl.config.name) &&
      /^[a-z0-9][a-z0-9._-]{0,213}$/.test(c.viaRaw.config.name)
        ? undefined
        : `${show(c.query)} -> ${show(c.viaUrl.config.name)}`,
    );
    expect(found).toEqual([]);
  });

  it("give a command with no shell metacharacter, exactly the shape the builder shows (no option injection)", () => {
    const alt = (items: readonly string[]) => `(?:${items.join("|")})`;
    const escaped = CLI_PACKAGE.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
    const shape = new RegExp(
      `^${alt(Object.values(RUNNER).map((tokens) => tokens.join(" ")))} ${escaped} create [a-z0-9][a-z0-9._-]* ` +
        `--layout ${alt(LAYOUTS)} --backend ${alt(BACKENDS)} --ui ${alt(UI_LIBRARIES)} --db ${alt(DATABASES)} ` +
        `--auth ${alt(AUTHS)} --addons (?:none|${alt(ADDONS)}(?:,${alt(ADDONS)})*) --lint ${alt(LINTERS)} ` +
        `--pm ${alt(PACKAGE_MANAGERS)}(?: --no-git)?(?: --install)?$`,
    );
    const found = violations(garbageCases(), (c) =>
      results(c)
        .map(([via, state]) => {
          const command = buildCreateCommand(state.config, state.run);
          const runner = RUNNER[state.config.packageManager].join(" ");
          const ok = /^[a-z0-9@/ ,._-]+$/.test(command) && shape.test(command) && command.startsWith(`${runner} `);
          return ok ? undefined : `${via} ${show(c.query)} -> ${show(command)}`;
        })
        .find((problem) => problem !== undefined),
    );
    expect(found).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 4. Idempotence
// ---------------------------------------------------------------------------------------------------------------

describe("idempotence", () => {
  it("re-reading what was read from a hostile query reports nothing and changes nothing", () => {
    const found = violations(garbageCases(), (c) =>
      results(c)
        .map(([via, state]) => {
          const again = configFromSearchParams(searchParamsFromConfig(state.config, state.run));
          const expected = canon({ config: state.config, run: state.run, ignored: [] });
          return canon(again) === expected ? undefined : `${via} ${show(c.query)} -> ${show(state)} -> ${show(again)}`;
        })
        .find((problem) => problem !== undefined),
    );
    expect(found).toEqual([]);
  });

  it("reads the same twice, and the same from the written link as from its string form", () => {
    const found = violations(garbageCases(), (c) => {
      const again = parse(c.query);
      return canon(again) === canon(c.viaUrl) ? undefined : `${show(c.query)} -> ${show(c.viaUrl)} vs ${show(again)}`;
    });
    expect(found).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 5. One bad value is reported once and moves nothing else
// ---------------------------------------------------------------------------------------------------------------

describe("reporting", () => {
  const noise = (rng: Rng): Entry[] =>
    range(rng.int(4)).map((): Entry => [rng.pick(UNKNOWN_KEYS), garbageValue(rng, "x")]);

  it("lists nothing for a full valid link plus unknown keys, wherever they sit", () => {
    const rng = makeRng(51);
    const found = violations(range(1500), () => {
      const config = rng.pick(VALID);
      const run = rng.pick(RUN_COMBOS);
      const state = parse(rng.shuffle([...searchParamsFromConfig(config, run), ...noise(rng)]));
      return canon(state) === canon({ config, run, ignored: [] })
        ? undefined
        : `${show({ config, run })} -> ${show(state)}`;
    });
    expect(found).toEqual([]);
  });

  it("replacing one value with an invalid one gives exactly one entry for that key and changes nothing else", () => {
    const rng = makeRng(52);
    const found = violations(range(2500), () => {
      const config = rng.pick(VALID);
      const run = rng.pick(RUN_COMBOS);
      const key = rng.pick(KNOWN_KEYS);
      const bad = rng.pick(INVALID_VALUES[key]);
      const base = [...searchParamsFromConfig(config, run)];
      const extra = noise(rng);
      const broken = parse(rng.shuffle([...base.map(([k, v]): Entry => (k === key ? [k, bad] : [k, v])), ...extra]));
      const absent = parse(rng.shuffle([...base.filter(([k]) => k !== key), ...extra]));
      const context = `${show({ config, run })} ${key}=${show(bad)} -> ${show(broken)}`;

      if (broken.ignored.length !== 1 || !broken.ignored[0]?.startsWith(`${key}: `)) return `entries: ${context}`;
      // An invalid value is as good as a missing one, plus the report.
      if (canon({ config: broken.config, run: broken.run }) !== canon({ config: absent.config, run: absent.run }))
        return `differs from absent: ${context}`;
      if (absent.ignored.length !== 0) return `absent key reported: ${show(absent)}`;
      if (key === "name")
        return broken.config.name === DEFAULT_PROJECT_NAME && canon(broken.run) === canon(run)
          ? undefined
          : `name: ${context}`;
      if (key === "git" || key === "install") {
        const expectedRun = { ...run, [key]: RUN_DEFAULTS[key] };
        return canon(broken.run) === canon(expectedRun) && canon(broken.config) === canon(config)
          ? undefined
          : `run: ${context}`;
      }
      const field = FIELD_OF_KEY[key as keyof typeof FIELD_OF_KEY];
      // Every other field is unchanged, and the refused one is the default when that fits with the rest.
      if (canon(broken.config) !== canon({ ...config, [field]: broken.config[field] }))
        return `other field moved: ${context}`;
      if (canon(broken.run) !== canon(run)) return `run moved: ${context}`;
      const withDefault = { ...config, [field]: DEFAULTS[field] };
      if (projectConfigSchema.safeParse(withDefault).success && canon(broken.config) !== canon(withDefault))
        return `not the default: ${context}`;
      return undefined;
    });
    expect(found).toEqual([]);
  });

  it("a repeated key is ambiguous even when every copy is valid, and is reported once", () => {
    const rng = makeRng(53);
    const found = violations(range(1500), () => {
      const config = rng.pick(VALID);
      const run = rng.pick(RUN_COMBOS);
      const key = rng.pick(KNOWN_KEYS);
      const base = [...searchParamsFromConfig(config, run)];
      const copy: Entry = [
        key,
        rng.chance(0.5) ? (base.find(([k]) => k === key)?.[1] ?? "x") : rng.pick(VALID_VALUES[key]),
      ];
      const state = parse(rng.shuffle([...base, copy]));
      const absent = parse(base.filter(([k]) => k !== key));
      const ok =
        state.ignored.length === 1 &&
        new RegExp(`^${key}: .*twice`).test(state.ignored[0] ?? "") &&
        canon({ config: state.config, run: state.run }) === canon({ config: absent.config, run: absent.run });
      return ok ? undefined : `${show({ config, run })} ${key} x2 -> ${show(state)}`;
    });
    expect(found).toEqual([]);
  });

  it("ignores the order of the parameters and unknown keys: any permutation or insertion reads the same", () => {
    const rng = makeRng(54);
    const found = violations(garbageCases(), (c) => {
      const known = c.query.filter(([k]) => (KNOWN_KEYS as readonly string[]).includes(k));
      const shuffled = parse(rng.shuffle([...known, ...noise(rng)]));
      const baseline = parse(known);
      return canon(shuffled) === canon(baseline)
        ? undefined
        : `${show(known)} -> ${show(baseline)} vs ${show(shuffled)}`;
    });
    expect(found).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 6. Meaning: what the link says is what comes out
// ---------------------------------------------------------------------------------------------------------------

type Given = Partial<Record<Key, string>>;

/** The reader's contract stated from scratch: given options stay, earlier wizard steps win over later ones. */
function expectedFor(given: Given) {
  const layout = given.layout;
  let backend = given.backend;
  const database = given.db;
  let auth = given.auth;
  const moved: string[] = [];
  if (backend === "nestjs" && layout === "single") {
    backend = "next";
    moved.push("backend");
  }
  if (auth === "better-auth" && database === "none") {
    auth = "none";
    moved.push("auth");
  }
  const addons = given.addons === undefined ? [...ADDONS] : given.addons === "none" ? [] : given.addons.split(",");
  const config = {
    name: given.name ?? DEFAULT_PROJECT_NAME,
    layout: layout ?? (backend === "nestjs" ? "turborepo" : "single"),
    backend: backend ?? "next",
    ui: given.ui ?? "prism",
    database: database ?? "postgres-drizzle",
    auth: auth ?? (database === "none" ? "none" : "better-auth"),
    addons,
    lint: given.lint ?? "biome",
    packageManager: given.pm ?? "pnpm",
  };
  const run = { git: given.git === undefined ? true : given.git === "true", install: given.install === "true" };
  return { config, run, moved };
}

describe("meaning", () => {
  it("keeps every given option that fits, moves a clashing later one (and says so), fills the rest", () => {
    const rng = makeRng(61);
    const found = violations(range(3000), () => {
      const given: Given = {};
      for (const key of KNOWN_KEYS) {
        if (rng.chance(0.5))
          given[key] =
            key === "addons"
              ? rng.shuffle(ADDONS).slice(0, rng.int(4)).join(",") || "none"
              : rng.pick(VALID_VALUES[key]);
      }
      if (rng.chance(0.3)) Object.assign(given, { layout: "single", backend: "nestjs" });
      if (rng.chance(0.3)) Object.assign(given, { db: "none", auth: "better-auth" });
      const query = rng.shuffle(Object.entries(given));
      const state = parse(query);
      const expected = expectedFor(given);
      const movedKeys = state.ignored.map((entry) => entry.split(": ")[0]);
      const messages = COMPATIBILITY_RULES.filter((rule) => expected.moved.includes(rule.field)).map(
        (rule) => rule.message,
      );
      const ok =
        canon({ config: state.config, run: state.run }) === canon({ config: expected.config, run: expected.run }) &&
        canon(movedKeys) === canon(expected.moved) &&
        messages.every((message) => state.ignored.some((entry) => entry.includes(message)));
      return ok ? undefined : `${show(query)} -> ${show(state)} expected ${show(expected)}`;
    });
    expect(found).toEqual([]);
  });

  it("returns fresh objects: changing a result never changes the next one or the defaults", () => {
    const first = configFromSearchParams(new URLSearchParams());
    (first.config.addons as string[]).push("x");
    (first.config as { name: string }).name = "changed";
    (first.ignored as string[]).push("y");
    const second = configFromSearchParams(new URLSearchParams());
    expect(second).toEqual({
      config: { name: DEFAULT_PROJECT_NAME, ...DEFAULTS, addons: [...ADDONS] },
      run: RUN_DEFAULTS,
      ignored: [],
    });
    expect(second.config.addons).not.toBe(DEFAULTS.addons);
    expect([...DEFAULTS.addons]).toEqual([...ADDONS]);
  });

  it("writes a link without touching the config or run options it is given", () => {
    const deepFreeze = <T extends object>(value: T): T => {
      for (const item of Object.values(value)) if (item && typeof item === "object") deepFreeze(item);
      return Object.freeze(value);
    };
    const found = violations(
      VALID.filter((_, i) => i % 7 === 0),
      (config) => {
        const frozen = deepFreeze(structuredClone(config));
        try {
          const params = searchParamsFromConfig(frozen, Object.freeze({ git: false, install: true }));
          return canon(frozen) === canon(config) && params.get("git") === "false"
            ? undefined
            : `${show(config)} changed`;
        } catch (error) {
          return `${show(config)} threw on frozen input: ${String(error)}`;
        }
      },
    );
    expect(found).toEqual([]);
  });

  it("refuses huge values fast (no super-linear parsing), keeping the report short", () => {
    const huge = [
      `${"a".repeat(100_000)}!`,
      ",".repeat(100_000),
      `${" ".repeat(100_000)}x`,
      "docker,".repeat(20_000),
      "-".repeat(100_000),
      "\n".repeat(100_000),
      "\u{1f600}".repeat(50_000),
      `${"a.".repeat(50_000)}.`,
    ];
    const started = performance.now();
    const found = violations(
      KNOWN_KEYS.flatMap((key) => huge.map((value) => ({ key, value }))),
      ({ key, value }) => {
        const state = parse([[key, value]]);
        const ok =
          projectConfigSchema.safeParse(state.config).success &&
          state.ignored.length === 1 &&
          (state.ignored[0]?.length ?? 999) < 200;
        return ok ? undefined : `${key}=${show(value.slice(0, 20))}...(${value.length}) -> ${show(state)}`;
      },
    );
    expect(found).toEqual([]);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
