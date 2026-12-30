import { DEFAULTS, type ProjectConfig } from "@defied-forge/stack-config";
import { describe, expect, it } from "vitest";
import { describeSelection, type EnvVar, GeneratorError, generate, type Module, requiredSelections } from "../src";

const config: ProjectConfig = { name: "shop", ...DEFAULTS, addons: [...DEFAULTS.addons] };
const versions = { next: "16.4.6", react: "19.3.1", typescript: "5.9.3", "@biomejs/biome": "2.6.9" };

const base: Module = {
  id: "base",
  when: () => true,
  implements: (c) => [`layout:${c.layout}`],
  files: {
    web: {
      "src/app/layout.tsx": [
        'import "./globals.css";',
        "// forge:slot imports",
        "export default function Layout() {",
        "  return (",
        "    <html>",
        "      {/* forge:slot providers */}",
        "    </html>",
        "  );",
        "}",
        "",
      ].join("\n"),
      "README.md": "# __projectName__\n",
    },
  },
  packageJson: {
    root: { dependencies: ["next", "react"], scripts: { build: "next build" }, fields: { engines: { node: ">=22" } } },
  },
};

const run = (modules: readonly Module[], c: ProjectConfig = config) => generate({ config: c, modules, versions });

describe("generate", () => {
  it("interpolates placeholders, removes unfilled slots and synthesizes package.json", () => {
    const { tree, modules } = run([base]);
    expect(modules).toEqual(["base"]);
    expect([...tree.keys()]).toEqual(["README.md", "package.json", "src/app/layout.tsx"]);
    expect(tree.get("README.md")).toBe("# shop\n");
    expect(tree.get("src/app/layout.tsx")).not.toContain("forge:slot");
    expect(JSON.parse(tree.get("package.json") ?? "")).toEqual({
      name: "shop",
      version: "0.1.0",
      private: true,
      engines: { node: ">=22" },
      scripts: { build: "next build" },
      dependencies: { next: "16.4.6", react: "19.3.1" },
    });
  });

  it("accepts a project whose own name reads like a marker", () => {
    expect(run([base], { ...config, name: "forge-slot" }).tree.get("README.md")).toBe("# forge-slot\n");
  });

  it("fills slots at the marker's indentation, in module order", () => {
    const providers: Module = {
      id: "a",
      when: () => true,
      implements: () => [],
      slots: { providers: "<A>\n  <B />\n</A>", imports: 'import { A } from "a";' },
    };
    const second: Module = { id: "b", when: () => true, implements: () => [], slots: { providers: "<C />" } };
    const layout = run([base, providers, second]).tree.get("src/app/layout.tsx");
    expect(layout).toContain('import "./globals.css";\nimport { A } from "a";\nexport default');
    expect(layout).toContain("    <html>\n      <A>\n        <B />\n      </A>\n      <C />\n    </html>");
  });

  it("skips modules whose `when` is false and reports selections no module implements", () => {
    const off: Module = {
      id: "lint/biome",
      when: (c) => c.lint === "biome",
      implements: () => ["lint:biome"],
      files: { web: { "biome.json": "{}" } },
    };
    const result = run([base, off], { ...config, lint: "none", database: "none", auth: "none", addons: ["docker"] });
    expect(result.modules).toEqual(["base"]);
    expect(result.tree.has("biome.json")).toBe(false);
    expect(result.pending).toEqual(["backend:next", "ui:prism", "packageManager:pnpm", "addon:docker"]);
  });

  it("is deterministic: same input, same bytes and order", () => {
    const first = [...run([base]).tree];
    const second = [...run([base]).tree];
    expect(second).toEqual(first);
  });

  it("writes .env.example from module env vars, never real values", () => {
    const db: Module = {
      id: "db",
      when: () => true,
      implements: () => [],
      env: [{ key: "DATABASE_URL", example: "postgres://localhost:5432/shop", description: "Postgres connection" }],
    };
    expect(run([base, db]).tree.get(".env.example")).toBe(
      "# Postgres connection\nDATABASE_URL=postgres://localhost:5432/shop\n",
    );
  });

  // A value for this copy only (compose's project name): another clone doesn't need it.
  it("keeps localOnly variables out of .env.example, and writes none when every variable is local", () => {
    const password: EnvVar = {
      key: "COPY_ID",
      example: "",
      description: "local",
      local: "secret",
      localOnly: true,
    };
    const local: Module = {
      id: "local",
      when: () => true,
      implements: () => [],
      env: [
        { key: "DATABASE_URL", example: "postgres://localhost:5432/shop", description: "Postgres connection" },
        password,
      ],
    };
    const result = run([base, local]);
    expect(result.tree.get(".env.example")).toBe(
      "# Postgres connection\nDATABASE_URL=postgres://localhost:5432/shop\n",
    );
    expect(result.env.map((variable) => variable.key)).toEqual(["DATABASE_URL", "COPY_ID"]);
    const onlyLocal: Module = { ...local, env: [password] };
    expect(run([base, onlyLocal]).tree.has(".env.example")).toBe(false);
  });

  it("accepts extra placeholders, but projectName always comes from the config", () => {
    const schema: Module = {
      id: "s",
      when: () => true,
      implements: () => [],
      files: { web: { "a.json": "__toolVersion__ __projectName__" } },
    };
    const { tree } = generate({
      config,
      modules: [schema],
      versions,
      placeholders: { toolVersion: "2.6.9", projectName: "evil" },
    });
    expect(tree.get("a.json")).toBe("2.6.9 shop");
  });

  it("writes package.json with a fixed key order, keeping empty module fields", () => {
    const extra: Module = {
      id: "x",
      when: () => true,
      implements: () => [],
      packageJson: { root: { fields: { files: [], browserslist: ["defaults"] } } },
    };
    expect(run([base, extra]).tree.get("package.json")).toBe(
      [
        "{",
        '  "name": "shop",',
        '  "version": "0.1.0",',
        '  "private": true,',
        '  "browserslist": [',
        '    "defaults"',
        "  ],",
        '  "engines": {',
        '    "node": ">=22"',
        "  },",
        '  "files": [],',
        '  "scripts": {',
        '    "build": "next build"',
        "  },",
        '  "dependencies": {',
        '    "next": "16.4.6",',
        '    "react": "19.3.1"',
        "  }",
        "}",
        "",
      ].join("\n"),
    );
  });

  it("treats the same field value with keys in another order as agreement, not a conflict", () => {
    const a: Module = {
      id: "a",
      when: () => true,
      implements: () => [],
      packageJson: { root: { fields: { exports: { import: "./a.js", types: "./a.d.ts" } } } },
    };
    const b: Module = {
      id: "b",
      when: () => true,
      implements: () => [],
      packageJson: { root: { fields: { exports: { types: "./a.d.ts", import: "./a.js" } } } },
    };
    expect(() => run([a, b])).not.toThrow();
  });

  it("normalizes CRLF to LF in templates and in slot fills", () => {
    const crlf: Module = {
      id: "crlf",
      when: () => true,
      implements: () => [],
      files: { web: { "a.ts": "const a = 1;\r\n// forge:slot more\r\nconst b = 2;\r\n" } },
    };
    const fill: Module = {
      id: "fill",
      when: () => true,
      implements: () => [],
      slots: { more: "const c = 3;\r\nconst d = 4;\r\n" },
    };
    expect(run([crlf, fill]).tree.get("a.ts")).toBe("const a = 1;\nconst c = 3;\nconst d = 4;\nconst b = 2;\n");
  });

  it("keeps blank fill lines blank (no trailing indentation) and drops trailing newlines", () => {
    const host: Module = {
      id: "h",
      when: () => true,
      implements: () => [],
      files: { web: { "a.ts": "{\n  // forge:slot body\n}\n" } },
    };
    const fill: Module = {
      id: "f",
      when: () => true,
      implements: () => [],
      slots: { body: "one();\n   \ntwo();\n\n\n" },
    };
    expect(run([host, fill]).tree.get("a.ts")).toBe("{\n  one();\n\n  two();\n}\n");
  });

  it("uses each file type's own comment syntax for markers", () => {
    const files: Module = {
      id: "files",
      when: () => true,
      implements: () => [],
      files: {
        web: {
          "README.md": "# Title\n<!-- forge:slot readme -->\n",
          "app.css": "/* forge:slot css */\n",
          "compose.yml": "services:\n  # forge:slot services\n",
        },
      },
    };
    const fill: Module = {
      id: "fill",
      when: () => true,
      implements: () => [],
      slots: { readme: "Extra.", css: ".a {}", services: "db:\n  image: postgres" },
    };
    const { tree } = run([files, fill]);
    expect(tree.get("README.md")).toBe("# Title\nExtra.\n");
    expect(tree.get("app.css")).toBe(".a {}\n");
    expect(tree.get("compose.yml")).toBe("services:\n  db:\n    image: postgres\n");
  });

  it("computes slot fills from the config when `slots` is a function", () => {
    const host: Module = {
      id: "h",
      when: () => true,
      implements: () => [],
      files: { web: { "compose.yml": "services:\n  # forge:slot services\n" } },
    };
    const db: Module = {
      id: "db",
      when: () => true,
      implements: () => [],
      slots: (c): Record<string, string> => (c.database === "none" ? {} : { services: "db:\n  image: postgres" }),
    };
    expect(run([host, db]).tree.get("compose.yml")).toBe("services:\n  db:\n    image: postgres\n");
    expect(run([host, db], { ...config, database: "none", auth: "none" }).tree.get("compose.yml")).toBe("services:\n");
  });

  it("computes env vars from the config when `env` is a function", () => {
    const db: Module = {
      id: "db",
      when: () => true,
      implements: () => [],
      env: (c) => [{ key: "URL", example: c.layout === "turborepo" ? "deep" : "flat", description: "u" }],
    };
    expect(run([db]).tree.get(".env.example")).toContain("URL=flat");
    expect(run([db], { ...config, layout: "turborepo" }).tree.get(".env.example")).toContain("URL=deep");
  });

  it("returns env vars and next steps of the selected modules, in module order", () => {
    const a: Module = {
      id: "a",
      when: () => true,
      implements: () => [],
      env: [{ key: "SECRET", example: "", description: "s", local: "secret" }],
      nextSteps: () => [{ command: "docker compose up -d db" }],
    };
    const b: Module = { id: "b", when: () => true, implements: () => [], nextSteps: () => [{ script: "db:push" }] };
    const off: Module = { id: "off", when: () => false, implements: () => [], nextSteps: () => [{ script: "never" }] };
    const result = run([a, b, off]);
    expect(result.env).toEqual([{ key: "SECRET", example: "", description: "s", local: "secret" }]);
    expect(result.nextSteps).toEqual([{ command: "docker compose up -d db" }, { script: "db:push" }]);
  });

  it("places workspaces: one folder and package.json for single, root + apps/web + apps/api for turborepo", () => {
    const app: Module = {
      id: "app",
      when: () => true,
      implements: () => [],
      files: {
        root: { "README.md": "r" },
        web: { "src/page.tsx": "w" },
        api: { "src/index.ts": "a" },
        db: { "src/db.ts": "d" },
      },
      packageJson: (c) => ({
        root: { scripts: { build: c.layout === "turborepo" ? "turbo run build" : "next build" } },
        web: { dependencies: ["next"] },
        api: { dependencies: ["react"] },
        db: { devDependencies: ["typescript"] },
      }),
      env: [{ key: "A", example: "1", description: "a" }],
    };
    const single = generate({ config, modules: [app], versions });
    expect([...single.tree.keys()]).toEqual([
      ".env.example",
      "README.md",
      "package.json",
      "src/db.ts",
      "src/index.ts",
      "src/page.tsx",
    ]);
    expect(JSON.parse(single.tree.get("package.json") ?? "")).toMatchObject({
      name: "shop",
      dependencies: { next: "16.4.6", react: "19.3.1" },
    });
    expect(single.envDir).toBe("");

    const turbo = generate({ config: { ...config, layout: "turborepo" }, modules: [app], versions });
    expect([...turbo.tree.keys()]).toEqual([
      ".env.example",
      "README.md",
      "apps/api/package.json",
      "apps/api/src/index.ts",
      "apps/web/package.json",
      "apps/web/src/page.tsx",
      "package.json",
      "packages/db/package.json",
      "packages/db/src/db.ts",
    ]);
    expect(JSON.parse(turbo.tree.get("package.json") ?? "")).toEqual({
      name: "shop",
      version: "0.1.0",
      private: true,
      scripts: { build: "turbo run build" },
    });
    expect(JSON.parse(turbo.tree.get("apps/web/package.json") ?? "").name).toBe("web");
    expect(JSON.parse(turbo.tree.get("apps/api/package.json") ?? "").name).toBe("api");
    expect(JSON.parse(turbo.tree.get("packages/db/package.json") ?? "").name).toBe("@repo/db");
    expect(turbo.envDir).toBe("");
  });

  it("refuses a template named package.json in any folder", () => {
    const nested: Module = {
      id: "n",
      when: () => true,
      implements: () => [],
      files: { web: { "sub/package.json": "{}" } },
    };
    expect(() => generate({ config, modules: [nested], versions })).toThrow(/sub\/package.json is generated/);
  });

  it("leaves __dirname and __esModule alone", () => {
    const node: Module = {
      id: "n",
      when: () => true,
      implements: () => [],
      files: { web: { "x.cjs": "console.log(__dirname, exports.__esModule);" } },
    };
    expect(run([node]).tree.get("x.cjs")).toBe("console.log(__dirname, exports.__esModule);");
  });
});

describe("generate: conflicts are errors, never silent", () => {
  const extra = (patch: Partial<Module>): Module => ({ id: "extra", when: () => true, implements: () => [], ...patch });
  const fails = (modules: readonly Module[], message: RegExp) => {
    expect(() => run(modules)).toThrow(GeneratorError);
    expect(() => run(modules)).toThrow(message);
  };

  it("two modules writing the same file", () =>
    fails([base, extra({ files: { web: { "README.md": "x" } } })], /README.md is written by both base and extra/));
  it("unknown placeholder", () =>
    fails(
      [extra({ files: { web: { "a.ts": "const x = __projectname__;" } } })],
      /unknown placeholder __projectname__/,
    ));
  it("a placeholder named like an Object.prototype key", () =>
    fails(
      [extra({ files: { web: { "a.ts": "__constructor__ __toString__" } } })],
      /unknown placeholder __constructor__/,
    ));
  it("filling a slot nobody declares", () => fails([base, extra({ slots: { sidebar: "x" } })], /fills slot "sidebar"/));
  it("same slot declared in two files", () =>
    fails(
      [base, extra({ files: { web: { "b.tsx": "// forge:slot imports\n" } } })],
      /slot "imports" is declared in both/,
    ));
  it("dependency missing from the catalog", () =>
    fails(
      [extra({ packageJson: { root: { dependencies: ["left-pad"] } } })],
      /"left-pad" is not in the versions catalog/,
    ));
  it("same script, different command", () =>
    fails(
      [base, extra({ packageJson: { root: { scripts: { build: "tsc" } } } })],
      /script "build" is defined by both base and extra/,
    ));
  it("same field, different value", () =>
    fails(
      [base, extra({ packageJson: { root: { fields: { engines: { node: ">=20" } } } } })],
      /field "engines" is set differently/,
    ));
  it("managed package.json field", () =>
    fails([extra({ packageJson: { root: { fields: { name: "x" } } } })], /field "name" is managed/));
  it("dependency and devDependency at once", () =>
    fails(
      [base, extra({ packageJson: { root: { devDependencies: ["react"] } } })],
      /both a dependency and a devDependency/,
    ));
  it("a template named package.json", () =>
    fails([extra({ files: { web: { "package.json": "{}" } } })], /package.json is generated/));
  it("module registered twice", () => fails([base, base], /registered twice/));
  it("duplicate env var", () =>
    fails(
      [
        extra({
          env: [
            { key: "A", example: "", description: "" },
            { key: "A", example: "", description: "" },
          ],
        }),
      ],
      /A is declared twice/,
    ));

  it.each(["../escape.txt", "/etc/passwd", "C:/x.txt", "a\\b.txt", "a//b", "./a", "src/con.ts", "trailing.", "a?b"])(
    "unsafe path %j",
    (path) => {
      fails([extra({ files: { web: { [path]: "x" } } })], /Unsafe path/);
    },
  );

  it("paths that differ only by case", () =>
    fails([extra({ files: { web: { "Readme.md": "a", "README.md": "b" } } })], /differ only by case/));
  it("same slot twice in one file", () =>
    fails([extra({ files: { web: { "a.ts": "// forge:slot x\n// forge:slot x\n" } } })], /slot "x" is declared twice/));
  it("a fill that contains a marker", () =>
    fails([base, extra({ slots: { imports: "// forge:slot sneaky" } })], /contains a forge:slot marker/));
  it("a Markdown heading is text, not a slot", () =>
    fails([extra({ files: { web: { "README.md": "# forge:slot install\n" } } })], /malformed forge:slot marker/));
  it("a marker with the wrong closer", () =>
    fails([extra({ files: { web: { "a.ts": "// forge:slot x -->\n" } } })], /malformed forge:slot marker/));
  // A marker the engine doesn't recognise isn't filled: it must stop generation, not reach the project as a comment.
  const MISSPELT = [
    "forge:Slot x",
    "FORGE:SLOT x",
    "forge-slot x",
    "forge_slot x",
    "forge: slot x",
    "forge slot x",
    "forge::slot x",
    "forge/slot x",
  ];
  it.each([...MISSPELT, "forge:slot X", "forge:slot"])("a marker written %j", (marker) =>
    fails([extra({ files: { web: { "a.ts": `// ${marker}\n` } } })], /malformed forge:slot marker/),
  );
  it.each(MISSPELT)("a fill that contains %j", (marker) =>
    fails([base, extra({ slots: { imports: `// ${marker}` } })], /contains a forge:slot marker/),
  );
  it("an integer-like package.json field", () =>
    fails([extra({ packageJson: { root: { fields: { "10": 1 } } } })], /"10" is not a valid field name/));
});

describe("describeSelection", () => {
  it("uses the wizard labels, including addons", () => {
    expect(describeSelection("database:postgres-drizzle")).toBe("Postgres + Drizzle");
    expect(describeSelection("addon:github-actions")).toBe("GitHub Actions");
    expect(describeSelection("lint:eslint")).toBe("ESLint + Prettier");
  });
});

describe("requiredSelections", () => {
  it("lists every non-none value plus each addon", () => {
    expect(requiredSelections(config)).toEqual([
      "layout:single",
      "backend:next",
      "ui:prism",
      "database:postgres-drizzle",
      "auth:better-auth",
      "lint:biome",
      "packageManager:pnpm",
      "addon:docker",
      "addon:github-actions",
      "addon:vitest",
      "addon:agent-rules",
    ]);
  });
});
