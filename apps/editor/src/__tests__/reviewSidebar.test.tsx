import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HistoryRow } from "../components/modes/review/HistoryRow";
import { getReviewSide } from "../components/modes/review/useReviewSession";
import { GitHubSyncCard } from "../components/modes/review/GitHubSyncCard";
import type { ProjectStatus } from "../git";
import { TooltipPrimitives } from "@viritura/ui";
import userEvent from "@testing-library/user-event";

afterEach(cleanup);

const CONNECTED_STATUS: ProjectStatus = {
  mode: "project",
  name: "Project",
  branch: "main",
  dirty: false,
  remoteUrl: "https://github.com/composer/quartet.git",
  aheadCount: 0,
  behindCount: 0,
  commitCount: 5,
};

describe("GitHub sync footer", () => {
  it.each([
    { aheadCount: 0, behindCount: 2, label: "Pull 2" },
    { aheadCount: 3, behindCount: 0, label: "Push 3" },
    { aheadCount: 0, behindCount: 0, label: "Fetch" },
    { aheadCount: 0, behindCount: null, label: "Fetch" },
  ])("offers only $label for the current sync state", ({ aheadCount, behindCount, label }) => {
    const onFetch = vi.fn();
    const onPull = vi.fn();
    const onPush = vi.fn();
    render(
      <GitHubSyncCard
        githubRepository={{ fullName: "composer/quartet", htmlUrl: "https://github.com/composer/quartet" }}
        status={{ ...CONNECTED_STATUS, aheadCount, behindCount }}
        busy={false}
        onFetch={onFetch}
        onPull={onPull}
        onPush={onPush}
        onDisconnect={vi.fn()}
      />,
      { wrapper: TooltipPrimitives.Provider },
    );
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(onFetch).toHaveBeenCalledTimes(label === "Fetch" ? 1 : 0);
    expect(onPull).toHaveBeenCalledTimes(label.startsWith("Pull") ? 1 : 0);
    expect(onPush).toHaveBeenCalledTimes(label.startsWith("Push") ? 1 : 0);
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.queryByText("main")).toBeNull();
    expect(screen.queryByText("Disconnect")).toBeNull();
  });

  it.each([
    { aheadCount: 0, busy: true },
    { aheadCount: 2, busy: false },
  ])("disables Pull while busy or diverged without changing its label", ({ aheadCount, busy }) => {
    const onPull = vi.fn();
    render(
      <GitHubSyncCard
        githubRepository={{ fullName: "composer/quartet", htmlUrl: "https://github.com/composer/quartet" }}
        status={{ ...CONNECTED_STATUS, aheadCount, behindCount: 3 }}
        busy={busy}
        onFetch={vi.fn()}
        onPull={onPull}
        onPush={vi.fn()}
        onDisconnect={vi.fn()}
      />,
      { wrapper: TooltipPrimitives.Provider },
    );
    const button = screen.getByRole("button", { name: "Pull 3" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe(String(busy));
    fireEvent.click(button);
    expect(onPull).not.toHaveBeenCalled();
    if (!busy) expect(screen.getByRole("status").textContent).toContain("diverged");
  });

  it("keeps Disconnect in the overflow menu and requires confirmation", async () => {
    const user = userEvent.setup();
    const onDisconnect = vi.fn();
    render(
      <GitHubSyncCard
        githubRepository={{ fullName: "composer/quartet", htmlUrl: "https://github.com/composer/quartet" }}
        status={CONNECTED_STATUS}
        busy={false}
        onFetch={vi.fn()}
        onPull={vi.fn()}
        onPush={vi.fn()}
        onDisconnect={onDisconnect}
      />,
      { wrapper: TooltipPrimitives.Provider },
    );
    await user.click(screen.getByRole("button", { name: "GitHub connection actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Disconnect GitHub" }));
    expect(onDisconnect).not.toHaveBeenCalled();
    expect(screen.getByText(/GitHub repository stays intact/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(onDisconnect).toHaveBeenCalledOnce();
  });
});

describe("review sidebar selection", () => {
  it("identifies both sides of the active comparison", () => {
    const selection = { from: "older", to: "newer" };

    expect(getReviewSide(selection, "older")).toBe("from");
    expect(getReviewSide(selection, "newer")).toBe("to");
    expect(getReviewSide(selection, "unselected")).toBeNull();
  });

  it("renders history entries as keyboard-accessible selected rows", () => {
    const onToggle = vi.fn();
    render(
      <HistoryRow
        label="Dynamics changed"
        sublabel="Composer · just now"
        sha="abc1234"
        checked
        side="to"
        onToggle={onToggle}
      />,
    );

    const row = screen.getByRole("button", { name: "Dynamics changed, after revision" });
    expect(row.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("After")).toBeTruthy();
    expect(screen.getByText("abc1234").parentElement).toBe(screen.getByText("Composer · just now").parentElement);
    fireEvent.click(row);
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it("uses the score-diff red for the Before badge", () => {
    render(
      <HistoryRow
        label="Earlier revision"
        sublabel="Composer · yesterday"
        checked
        side="from"
        onToggle={() => undefined}
      />,
    );

    expect(screen.getByText("Before").style.background).toBe("#c62828");
  });
});
