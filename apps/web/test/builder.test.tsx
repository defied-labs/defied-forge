import { buildCreateCommand } from "@defied-forge/stack-config";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Builder, INITIAL_CONFIG } from "@/components/builder/builder";

function commandText(): string {
  const group = screen.getByRole("group", { name: "Generated command" });
  const command = group.querySelector('[data-slot="command"]');
  if (!command) throw new Error("command text not rendered");
  return command.textContent ?? "";
}

function setup() {
  const user = userEvent.setup();
  render(<Builder />);
  return user;
}

describe("Builder", () => {
  it("starts with the default stack's command", () => {
    setup();
    expect(commandText()).toBe(buildCreateCommand(INITIAL_CONFIG));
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
    await user.click(within(screen.getByRole("radiogroup", { name: /Database/ })).getByLabelText(/^None/));
    const notice = document.querySelector('[aria-live="polite"]');
    expect(notice?.textContent).toBe(
      "Authentication switched to None: Better Auth stores users and sessions, so it needs a database.",
    );
    await user.click(within(screen.getByRole("radiogroup", { name: /Database/ })).getByLabelText(/SQLite/));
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

describe("commandSegments", () => {
  it("keeps each flag with its value so wrapping never splits a pair, and rejoins to the exact command", async () => {
    const { commandSegments } = await import("@/components/site/command-box");
    const command = buildCreateCommand(INITIAL_CONFIG);
    const segments = commandSegments(command);
    expect(segments[0]).toBe("pnpm dlx @defied/forge-cli create my-app");
    expect(segments).toContain("--auth better-auth");
    expect(segments.join(" ")).toBe(command);
  });
});
