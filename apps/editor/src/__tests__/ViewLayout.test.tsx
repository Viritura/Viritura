import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FormInput } from "@viritura/ui";
import { ViewLayout } from "../components/ViewLayout";
import { requestPanelToggle } from "../keyboard/panelToggle";
import { useWorkspaceDockStore } from "../store/workspaceDockStore";

afterEach(() => {
  cleanup();
  useWorkspaceDockStore.setState(useWorkspaceDockStore.getInitialState());
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("ViewLayout left panel", () => {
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

    await user.click(screen.getByRole("button", { name: "Move panel" }));
    await user.click(screen.getByRole("button", { name: "Dock bottom" }));
    expect(draft.closest("[data-workspace-panel]")?.getAttribute("data-side")).toBe("bottom");
    expect(screen.getByRole("textbox", { name: "Draft" })).toBe(draft);
    expect((draft as HTMLInputElement).value).toBe("Unsubmitted");
    expect(JSON.parse(inset.textContent ?? "")).toMatchObject({ left: 0, bottom: 280 });

    await user.click(screen.getByRole("button", { name: "Move status bar" }));
    await user.click(screen.getByRole("button", { name: "Dock right" }));
    expect(screen.getByText("View controls").closest("[data-workspace-status-zone]")?.getAttribute("data-side")).toBe(
      "right",
    );
    expect(JSON.parse(inset.textContent ?? "")).toMatchObject({ right: 116, bottom: 224 });
    expect(JSON.parse(localStorage.getItem("viritura.workspace.docking") ?? "")).toMatchObject({
      panelSides: { "move-test-left": "bottom" },
      statusSide: "right",
      statusPinned: true,
    });
  });

  it("keeps the docked panel available and reports a blocked pop-up", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "open").mockReturnValue(null);
    render(
      <ViewLayout layoutId="popup-test" leftPanel={{ content: <FormInput aria-label="Draft" /> }}>
        {(insets) => <output aria-label="Left inset">{insets.left}</output>}
      </ViewLayout>,
    );
    await user.click(screen.getByRole("button", { name: "Move panel" }));
    await user.click(screen.getByRole("button", { name: "Open in separate window" }));
    expect(screen.getByRole("alert").textContent).toContain("Allow pop-ups");
    expect(screen.getByRole("textbox", { name: "Draft" })).toBeTruthy();
    expect(screen.getByLabelText("Left inset").textContent).toBe("294");
  });
});
