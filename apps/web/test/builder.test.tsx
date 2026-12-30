import { buildCreateCommand, configFromSearchParams } from "@defied-forge/stack-config";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Builder, INITIAL_CONFIG } from "@/components/builder/builder";
import { Toaster } from "@/components/ui";

// Next keeps useSearchParams in step with history.replaceState: here it reads the address bar itself.
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

const open = (query = "") => window.history.replaceState(null, "", `/new${query && `?${query}`}`);
const LINKED = "layout=turborepo&backend=nestjs&db=sqlite-drizzle&pm=npm";

beforeEach(() => open());

function commandText(): string {
  const group = screen.getByRole("group", { name: "Generated command" });
  const command = group.querySelector('[data-slot="command"]');
  if (!command) throw new Error("command text not rendered");
  return command.textContent ?? "";
}

const Page = () => (
  <>
    <Builder />
    <Toaster />
  </>
);

function setup() {
  const user = userEvent.setup();
  render(<Page />);
  return user;
}

describe("Builder", () => {
  it("starts with the default stack's command", () => {
    setup();
    expect(commandText()).toBe(buildCreateCommand(INITIAL_CONFIG));
  });

  it("builds the command from URL options", () => {
    open(LINKED);
    setup();
    const command = commandText();
    expect(command).toMatch(/^npx --yes\b/);
    expect(command).toContain("--layout turborepo --backend nestjs");
    expect(command).toContain("--db sqlite-drizzle");
    expect(command).toContain("--pm npm");
  });

  it("explains invalid options from the URL", () => {
    open("db=mongo");
    setup();
    expect(screen.getByText('db: "mongo" isn\'t an option; using the default.')).toBeInTheDocument();
  });

  it("writes valid changes to the URL but not on render or with an invalid name", async () => {
    const user = setup();
    expect(window.location.search).toBe("");

    await user.click(within(screen.getByRole("radiogroup", { name: /Layout/ })).getByLabelText(/Turborepo/));
    const { pathname, search } = window.location;
    expect(pathname).toBe("/new");
    expect(new URLSearchParams(search).get("layout")).toBe("turborepo");

    const name = screen.getByLabelText("Project name");
    await user.clear(name);
    await user.type(name, "Bad Name");
    expect(new URLSearchParams(window.location.search).get("name")).not.toMatch(/bad|name/i);
  });

  // The header's "Builder" link, on this page: the component stays, only its URL changes.
  it("follows a URL that changes from outside the form", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Page />);
    await user.click(within(screen.getByRole("radiogroup", { name: /Layout/ })).getByLabelText(/Turborepo/));
    expect(commandText()).toContain("--layout turborepo");
    open();
    rerender(<Page />);
    expect(commandText()).toBe(buildCreateCommand(INITIAL_CONFIG));
    open("db=sqlite-drizzle&name=shop");
    rerender(<Page />);
    expect(commandText()).toContain("create shop");
    expect(commandText()).toContain("--db sqlite-drizzle");
    expect(screen.getByLabelText("Project name")).toHaveValue("shop");
  });

  it("resets a linked stack and clears notices", async () => {
    open(LINKED);
    const user = setup();
    expect(commandText()).toMatch(/^npx --yes\b/);

    await user.click(within(screen.getByRole("radiogroup", { name: /Layout/ })).getByLabelText(/Single app/));
    expect(document.querySelector('[aria-live="polite"]')?.textContent).not.toBe("");

    await user.click(screen.getByRole("button", { name: "Reset" }));
    expect(commandText()).toBe(buildCreateCommand(INITIAL_CONFIG));
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe("Options reset to the defaults.");
    expect(`${window.location.pathname}${window.location.search}`).toBe("/new");
  });

  it("copies a link that restores the current options", async () => {
    open(LINKED);
    const user = setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    await user.click(screen.getByRole("button", { name: "Copy link" }));

    const copied = writeText.mock.calls[0]?.[0];
    if (!copied) throw new Error("link was not copied");
    const url = new URL(copied);
    expect(url.origin).toBe(window.location.origin);
    expect(url.pathname).toBe("/new");
    expect(configFromSearchParams(url.searchParams)).toEqual(configFromSearchParams(new URLSearchParams(LINKED)));
    expect(await screen.findByText("Link copied")).toBeInTheDocument();
  });

  it("provides a fixed mobile command bar and copy action", async () => {
    const user = setup();
    const bar = screen.getByRole("group", { name: "Quick command" });
    const command = bar.querySelector("code");
    if (!command) throw new Error("mobile command not rendered");
    expect(bar).toHaveClass("fixed", "inset-x-0", "bottom-0", "lg:hidden");
    expect(command).toHaveClass("truncate");
    expect(screen.getByRole("form", { name: "Stack options" })).not.toHaveClass("pb-24");
    // index.css makes room for it, below the footer and around the focused option.
    expect(bar).toHaveAttribute("data-bottom-bar");

    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    await user.click(screen.getByRole("button", { name: "Copy command" }));
    expect(writeText).toHaveBeenCalledWith(commandText());
    expect(await screen.findByText("Command copied")).toBeInTheDocument();
  });

  it("dropping the database hides Better Auth and switches auth off in the command", async () => {
    const user = setup();
    const database = screen.getByRole("radiogroup", { name: /Database/ });
    await user.click(within(database).getByLabelText(/^None/));
    const auth = screen.getByRole("radiogroup", { name: /Authentication/ });
    expect(within(auth).queryByLabelText(/Better Auth/)).toBeNull();
    expect(commandText()).toContain("--db none --auth none");
  });

  it("offers NestJS only with Turborepo, and falls back when the layout changes", async () => {
    const user = setup();
    const backend = () => screen.getByRole("radiogroup", { name: /Backend/ });
    expect(within(backend()).queryByLabelText(/NestJS/)).toBeNull();

    await user.click(within(screen.getByRole("radiogroup", { name: /Layout/ })).getByLabelText(/Turborepo/));
    await user.click(within(backend()).getByLabelText(/NestJS/));
    expect(commandText()).toContain("--layout turborepo --backend nestjs");

    await user.click(within(screen.getByRole("radiogroup", { name: /Layout/ })).getByLabelText(/Single app/));
    expect(commandText()).toContain("--layout single --backend next");
    // The silent change is announced, with the reason, in a polite live region.
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe(
      "Backend switched to Next.js route handlers: NestJS runs as a separate app and needs --layout turborepo.",
    );
  });

  it("announces when one click changes another answer, and why", async () => {
    const user = setup();
    const database = screen.getByRole("group", { name: /Database/ });
    await user.click(within(database).getByLabelText(/^None/));
    const notice = document.querySelector('[aria-live="polite"]');
    expect(notice?.textContent).toBe(
      "Authentication switched to None: Better Auth stores users and sessions, so it needs a database.",
    );
    expect(within(database).getByText(/Authentication switched to None/)).toHaveAttribute("aria-hidden", "true");
    await user.click(within(database).getByLabelText(/SQLite/));
    expect(notice?.textContent).toBe("");
  });

  it("keeps addons in canonical order and writes none when empty", async () => {
    const user = setup();
    await user.click(screen.getByLabelText(/^Docker/));
    expect(commandText()).toContain("--addons github-actions,vitest,agent-rules");
    await user.click(screen.getByLabelText(/^Docker/));
    expect(commandText()).toContain("--addons docker,github-actions,vitest,agent-rules");
    await user.click(screen.getByLabelText(/^Docker/));
    await user.click(screen.getByLabelText(/^GitHub Actions/));
    await user.click(screen.getByLabelText(/^Vitest/));
    expect(commandText()).toContain("--addons agent-rules");
    await user.click(screen.getByLabelText(/^Agent rules/));
    expect(commandText()).toContain("--addons none");
  });

  it("git and install add a flag only when they differ from the default, and show in the recap", async () => {
    const user = setup();
    const base = buildCreateCommand(INITIAL_CONFIG);
    expect(commandText()).toBe(base);
    expect(commandText()).toContain("--lint biome");

    await user.click(screen.getByLabelText(/^Initialize a git repository/));
    expect(commandText()).toBe(`${base} --no-git`);
    await user.click(screen.getByLabelText(/^Install dependencies/));
    expect(commandText()).toBe(`${base} --no-git --install`);
    expect(screen.getByText("Install").nextElementSibling?.textContent).toBe("Yes");

    await user.click(screen.getByLabelText(/^Initialize a git repository/));
    expect(commandText()).toBe(`${base} --install`);
  });

  it("withholds the command while the project name is invalid", async () => {
    const user = setup();
    const name = screen.getByLabelText("Project name");
    await user.clear(name);
    await user.type(name, "Bad Name");
    expect(screen.queryByRole("group", { name: "Generated command" })).toBeNull();
    expect(screen.getByText(/Use lowercase letters/)).toBeInTheDocument();
    expect(name).toHaveAttribute("aria-invalid", "true");

    await user.clear(name);
    await user.type(name, "shop");
    expect(commandText()).toContain("@defied/forge-cli create shop ");
  });

  it("copies exactly the shown command", async () => {
    const user = setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    await user.click(screen.getByRole("button", { name: /^Copy:/ }));
    expect(writeText).toHaveBeenCalledWith(commandText());
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
  });
});

describe("the command box", () => {
  it("shows a project named like a word of the command without React errors, and lets a long name wrap", () => {
    const problems = vi.spyOn(console, "error").mockImplementation(() => {});
    const long = "a-really-long-project-name-that-never-fits";
    open("name=create");
    const { unmount } = render(<Page />);
    expect(commandText()).toContain("create create");
    unmount();
    open(`name=${long}`);
    render(<Page />);
    const word = within(screen.getByRole("group", { name: "Generated command" })).getByText(long).parentElement;
    expect(word).not.toHaveClass("whitespace-nowrap");
    expect(problems).not.toHaveBeenCalled();
    problems.mockRestore();
  });
});

describe("commandSegments", () => {
  it("doesn't leave npx alone on a line", async () => {
    const { commandSegments } = await import("@/components/site/command-box");
    expect(commandSegments("npx --yes @defied/forge-cli create a --db none")).toEqual([
      "npx --yes @defied/forge-cli create a",
      "--db none",
    ]);
  });

  it("keeps each flag with its value so wrapping never splits a pair, and rejoins to the exact command", async () => {
    const { commandSegments } = await import("@/components/site/command-box");
    const command = buildCreateCommand(INITIAL_CONFIG);
    const segments = commandSegments(command);
    expect(segments[0]).toBe("pnpm dlx @defied/forge-cli create my-app");
    expect(segments).toContain("--auth better-auth");
    expect(segments.join(" ")).toBe(command);
  });
});
