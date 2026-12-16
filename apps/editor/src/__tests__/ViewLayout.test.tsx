import { act, cleanup, fireEvent, render as renderWithTestingLibrary, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FormInput, Panel, TooltipPrimitives, WorkspaceShell } from "@viritura/ui";
import { ViewLayout } from "../components/ViewLayout";
import { requestPanelToggle } from "../keyboard/panelToggle";
import { useWorkspaceDockStore } from "../store/workspaceDockStore";

function render(ui: ReactNode) {
  return renderWithTestingLibrary(ui, { wrapper: TooltipPrimitives.Provider });
}

afterEach(() => {
  cleanup();
  useWorkspaceDockStore.setState(useWorkspaceDockStore.getInitialState());
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("Workspace panel docking", () => {
  it("snaps to the minimum when released before the collapse threshold", () => {
    render(
      <ViewLayout layoutId="left-panel-snap-test" leftPanel={{ content: <div>Activity tools</div> }}>
        <div>Main content</div>
      </ViewLayout>,
    );

    const resizeHandle = document.querySelector<HTMLElement>('[data-side="right"]');
    fireEvent.pointerDown(resizeHandle!, { clientX: 280, pointerId: 1 });
    fireEvent.pointerMove(resizeHandle!, { clientX: 190, pointerId: 1 });
    expect(resizeHandle!.parentElement?.style.width).toBe("190px");

    fireEvent.pointerUp(resizeHandle!, { clientX: 190, pointerId: 1 });

    expect(screen.getByText("Activity tools")).toBeTruthy();
    expect(resizeHandle!.parentElement?.style.width).toBe("200px");
    expect(window.localStorage.getItem("viritura.left-panel-snap-test.leftW")).toBe("200");
  });

  it("collapses while resizing across the threshold and reopens from the workspace edge", async () => {
    const user = userEvent.setup();
    render(
      <ViewLayout layoutId="left-panel-test" leftPanel={{ content: <div>Activity tools</div> }}>
        <div>Main content</div>
      </ViewLayout>,
    );

    const resizeHandle = document.querySelector<HTMLElement>('[data-side="right"]');
    expect(resizeHandle).toBeTruthy();
    const dock = resizeHandle!.closest<HTMLElement>("[data-workspace-panel]");
    expect(dock?.style.position).toBe("absolute");
    expect(dock?.style.left).toBe("14px");
    expect(dock?.style.bottom).toBe("14px");
    fireEvent.pointerDown(resizeHandle!, { clientX: 280, pointerId: 1 });
    fireEvent.pointerMove(resizeHandle!, { clientX: 180, pointerId: 1 });

    expect(resizeHandle!.parentElement?.style.width).toBe("180px");
    expect(window.localStorage.getItem("viritura.left-panel-test.leftW")).toBeNull();

    fireEvent.pointerMove(resizeHandle!, { clientX: 168, pointerId: 1 });
    expect(screen.getByText("Activity tools").closest("[data-collapse-pending]")).toBeTruthy();
    fireEvent.pointerUp(resizeHandle!, { clientX: 168, pointerId: 1 });

    expect(screen.queryByText("Activity tools")).toBeNull();
    expect(window.localStorage.getItem("viritura.left-panel-test.leftW:collapsed")).toBe("1");
    expect(window.localStorage.getItem("viritura.left-panel-test.leftW")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Show panels" }));

    expect(screen.getByText("Activity tools")).toBeTruthy();
    expect(window.localStorage.getItem("viritura.left-panel-test.leftW:collapsed")).toBe("0");

    act(() => requestPanelToggle());
    expect(screen.queryByText("Activity tools")).toBeNull();

    act(() => requestPanelToggle());
    expect(screen.getByText("Activity tools")).toBeTruthy();
  });

  it("shrinks a right panel from its left edge and reopens it on the right", async () => {
    const user = userEvent.setup();
    render(
      <ViewLayout layoutId="right-resize" rightPanel={{ content: "Inspector" }}>
        {(insets) => <output aria-label="Right inset">{insets.right}</output>}
      </ViewLayout>,
    );
    const resize = document.querySelector<HTMLElement>('[data-panel-resize][data-side="left"]')!;
    fireEvent.pointerDown(resize, { clientX: 400, pointerId: 1 });
    fireEvent.pointerMove(resize, { clientX: 490, pointerId: 1 });
    expect(resize.parentElement?.style.width).toBe("230px");
    fireEvent.pointerMove(resize, { clientX: 532, pointerId: 1 });
    fireEvent.pointerUp(resize, { clientX: 532, pointerId: 1 });

    expect(screen.queryByText("Inspector")).toBeNull();
    const recovery = screen.getByRole("button", { name: "Show right panel" });
    expect(recovery.parentElement?.dataset.side).toBe("right");
    expect(screen.getByLabelText("Right inset").textContent).toBe("32");
    await user.click(recovery);
    expect(screen.getByText("Inspector").closest<HTMLElement>("[data-workspace-panel]")?.style.width).toBe("230px");
  });

  it("resizes a bottom panel independently and reopens it above the status bar at its last height", async () => {
    const user = userEvent.setup();
    const docking = {
      panelSides: { tools: "bottom", inspector: "bottom" },
      statusSide: "bottom",
      onMove: vi.fn(),
      allowPopout: false,
    } as const;
    render(
      <WorkspaceShell
        docking={docking}
        statusBar="Status"
        statusVisible
        canvas={(insets) => <output aria-label="Bottom inset">{insets.bottom}</output>}
      >
        <Panel key="tools" side="left" dockLabel="tools" width={300} onResize={vi.fn()}>
          <FormInput aria-label="Draft" />
        </Panel>
        <Panel key="inspector" side="right" width={320}>
          Inspector
        </Panel>
      </WorkspaceShell>,
    );
    const draft = screen.getByRole("textbox", { name: "Draft" });
    const tools = draft.closest<HTMLElement>("[data-workspace-panel]")!;
    const inspector = screen.getByText("Inspector").closest<HTMLElement>("[data-workspace-panel]")!;
    const resize = tools.querySelector<HTMLElement>('[data-panel-resize][data-side="top"]')!;
    await user.type(draft, "Unsubmitted");
    fireEvent.pointerDown(resize, { clientY: 400, pointerId: 1 });
    fireEvent.pointerMove(resize, { clientY: 350, pointerId: 1 });
    fireEvent.pointerUp(resize, { clientY: 350, pointerId: 1 });
    expect(tools.style.height).toBe("260px");
    expect(inspector.style.height).toBe("210px");
    expect(screen.getByLabelText("Bottom inset").textContent).toBe("330");

    fireEvent.pointerDown(resize, { clientY: 350, pointerId: 2 });
    fireEvent.pointerMove(resize, { clientY: 500, pointerId: 2 });
    fireEvent.pointerUp(resize, { clientY: 500, pointerId: 2 });
    expect(tools.style.height).toBe("120px");
    expect(screen.getByLabelText("Bottom inset").textContent).toBe("280");

    fireEvent.pointerDown(resize, { clientY: 500, pointerId: 3 });
    fireEvent.pointerMove(resize, { clientY: 532, pointerId: 3 });
    expect(screen.getByRole("textbox", { name: "Draft" })).toBe(draft);
    fireEvent.pointerUp(resize, { clientY: 532, pointerId: 3 });
    expect(screen.queryByRole("textbox", { name: "Draft" })).toBeNull();
    const recovery = screen.getByRole("button", { name: "Show tools" });
    expect(recovery.parentElement?.dataset.side).toBe("bottom");
    expect(recovery.parentElement?.style.bottom).toBe("280px");
    await user.click(recovery);
    expect(tools.style.height).toBe("120px");
    expect(screen.getByRole("textbox", { name: "Draft" })).toBe(draft);
    expect(draft).toHaveProperty("value", "Unsubmitted");
  });

  it("reserves the selected edges and keeps the panel draft when moved", async () => {
    const user = userEvent.setup();
    render(
      <ViewLayout
        layoutId="move-test"
        leftPanel={{ content: <FormInput aria-label="Draft" /> }}
        statusBar="View controls"
      >
        {(insets) => <output aria-label="Inset">{JSON.stringify(insets)}</output>}
      </ViewLayout>,
    );
    const inset = screen.getByLabelText("Inset");
    const draft = screen.getByRole("textbox", { name: "Draft" });
    await user.type(draft, "Unsubmitted");
    expect(JSON.parse(inset.textContent ?? "")).toMatchObject({ left: 294, bottom: 56 });

    await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "Move panel" }) });
    await user.click(screen.getByRole("button", { name: "Dock bottom" }));
    expect(draft.closest("[data-workspace-panel]")?.getAttribute("data-side")).toBe("bottom");
    expect(screen.getByRole("textbox", { name: "Draft" })).toBe(draft);
    expect((draft as HTMLInputElement).value).toBe("Unsubmitted");
    expect(JSON.parse(inset.textContent ?? "")).toMatchObject({ left: 0, bottom: 280 });

    await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "Move status bar" }) });
    await user.click(screen.getByRole("button", { name: "Dock right" }));
    expect(screen.getByText("View controls").closest("[data-workspace-status-zone]")?.getAttribute("data-side")).toBe(
      "right",
    );
    expect(JSON.parse(inset.textContent ?? "")).toMatchObject({ right: 72, bottom: 224 });
    expect(JSON.parse(localStorage.getItem("viritura.workspace.docking") ?? "")).toMatchObject({
      panelSides: { "move-test-left": "bottom" },
      statusSide: "right",
      statusPinned: true,
    });
  });

  it("opens move options from the grab bar with the keyboard", async () => {
    const user = userEvent.setup();
    render(
      <ViewLayout layoutId="move-control-test" leftPanel={{ content: <div>Activity tools</div> }}>
        <div>Main content</div>
      </ViewLayout>,
    );

    const moveButton = screen.getByRole("button", { name: "Move panel" });
    moveButton.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Dock bottom" })).toBeTruthy();
  });

  it("opens move options on right-click or touch long-press, not on a plain click", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(
        <ViewLayout layoutId="move-gesture-test" leftPanel={{ content: <div>Activity tools</div> }}>
          <div>Main content</div>
        </ViewLayout>,
      );
      const grip = screen.getByRole("button", { name: "Move panel" });

      await user.click(grip);
      expect(screen.queryByRole("button", { name: "Dock bottom" })).toBeNull();

      await user.pointer({ keys: "[MouseRight]", target: grip });
      expect(screen.getByRole("button", { name: "Dock bottom" })).toBeTruthy();
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("button", { name: "Dock bottom" })).toBeNull();

      const touch = { pointerId: 7, pointerType: "touch", button: 0, isPrimary: true, clientX: 24, clientY: 24 };
      fireEvent.pointerDown(grip, touch);
      act(() => vi.advanceTimersByTime(300));
      fireEvent.pointerUp(grip, touch);
      expect(screen.queryByRole("button", { name: "Dock bottom" })).toBeNull();

      fireEvent.pointerDown(grip, touch);
      act(() => vi.advanceTimersByTime(500));
      expect(screen.getByRole("button", { name: "Dock bottom" })).toBeTruthy();
      fireEvent.pointerUp(grip, touch);
      fireEvent.click(grip, { detail: 1 });
      expect(screen.getByRole("button", { name: "Dock bottom" })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("only docks from the grab bar and does not open its menu after dragging", () => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    vi.spyOn(motion, "matches", "get").mockReturnValue(true);
    vi.spyOn(window, "matchMedia").mockReturnValue(motion);
    render(
      <ViewLayout layoutId="drag-to-edge-test" leftPanel={{ content: <div draggable>Palette item</div> }}>
        <div>Main content</div>
      </ViewLayout>,
    );

    const shell = document.querySelector<HTMLElement>("[data-workspace-shell]")!;
    const panel = document.querySelector<HTMLElement>("[data-workspace-panel]")!;
    vi.spyOn(shell, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 800, 600));
    vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(new DOMRect(14, 14, 280, 572));
    const dragArea = screen.getByRole("button", { name: "Move panel" });
    const drag = (target: HTMLElement) => {
      fireEvent.pointerDown(target, { pointerId: 1, button: 0, isPrimary: true, clientX: 24, clientY: 24 });
      fireEvent.pointerMove(target, { pointerId: 1, clientX: 400, clientY: 590 });
      fireEvent.pointerUp(target, { pointerId: 1, clientX: 400, clientY: 590 });
    };

    drag(screen.getByText("Palette item"));
    expect(panel.getAttribute("data-side")).toBe("left");

    drag(dragArea);
    fireEvent.click(dragArea, { detail: 1 });
    expect(panel.getAttribute("data-side")).toBe("bottom");
    expect(screen.queryByRole("button", { name: "Dock bottom" })).toBeNull();
  });

  it("keeps the docked panel available and reports a blocked pop-up", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "open").mockReturnValue(null);
    render(
      <ViewLayout layoutId="popup-test" leftPanel={{ content: <FormInput aria-label="Draft" /> }}>
        {(insets) => <output aria-label="Left inset">{insets.left}</output>}
      </ViewLayout>,
    );
    await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("button", { name: "Move panel" }) });
    await user.click(screen.getByRole("button", { name: "Open in separate window" }));
    expect(screen.getByRole("alert").textContent).toContain("Allow pop-ups");
    expect(screen.getByRole("textbox", { name: "Draft" })).toBeTruthy();
    expect(screen.getByLabelText("Left inset").textContent).toBe("294");
  });
});
