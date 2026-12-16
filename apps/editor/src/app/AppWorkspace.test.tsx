import { createRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Button, Panel, TooltipPrimitives, type WorkspaceInsets } from "@viritura/ui";
import type { ScoreCanvasHandle } from "../components/ScoreCanvas";
import { AppWorkspace } from "./AppWorkspace";
import type { WorkspaceMode } from "./workspaceMode";

vi.mock("./WorkspaceCanvas", () => ({
  WorkspaceCanvas: ({ insets }: { insets: WorkspaceInsets }) => (
    <output data-testid="canvas" data-left={insets.left} data-right={insets.right} data-bottom={insets.bottom} />
  ),
}));

const originalFullscreen = Object.getOwnPropertyDescriptor(document, "fullscreenElement");

afterEach(() => {
  cleanup();
  if (originalFullscreen) Object.defineProperty(document, "fullscreenElement", originalFullscreen);
  else Reflect.deleteProperty(document, "fullscreenElement");
});

function fullscreen(element: Element | null): void {
  act(() => {
    Object.defineProperty(document, "fullscreenElement", { configurable: true, value: element });
    document.dispatchEvent(new Event("fullscreenchange"));
  });
}

function PanelState() {
  const [count, setCount] = useState(0);
  return <Button onClick={() => setCount(count + 1)}>Panel {count}</Button>;
}

it("reclaims panel space in fullscreen without remounting the canvas or losing panel state", () => {
  const mode: WorkspaceMode = {
    kind: "write",
    canvasProps: {},
    panels: [
      <Panel key="tools" side="left" width={240}>
        <PanelState />
      </Panel>,
    ],
    statusBar: <span>Score controls</span>,
    leftPanelCollapsed: false,
    onExpandLeftPanel: vi.fn(),
    onTogglePanels: vi.fn(),
  };
  render(
    <TooltipPrimitives.Provider>
      <AppWorkspace
        canvasRef={createRef<ScoreCanvasHandle>()}
        selectedScoreIndex={0}
        expandedCondensingStaves={new Set()}
        viewMode="page"
        handleViewportChange={vi.fn()}
        handleLayoutsChange={vi.fn()}
        handlePrintOverflowChange={vi.fn()}
        keyboardActive={false}
        mode={mode}
      />
    </TooltipPrimitives.Provider>,
  );
  const canvas = screen.getByTestId("canvas");
  expect(Number(canvas.dataset.left)).toBeGreaterThan(240);
  fireEvent.click(screen.getByRole("button", { name: "Panel 0" }));
  fullscreen(document.documentElement);
  expect(screen.queryByRole("button", { name: "Panel 1" })).toBeNull();
  expect(screen.getByTestId("canvas")).toBe(canvas);
  expect(canvas.dataset.left).toBe("0");
  expect(canvas.dataset.right).toBe("0");
  fireEvent.mouseMove(window, { clientY: window.innerHeight - 1 });
  expect(canvas.dataset.bottom).toBe("0");
  fullscreen(null);
  expect(screen.getByRole("button", { name: "Panel 1" })).toBeTruthy();
  expect(screen.getByTestId("canvas")).toBe(canvas);
  expect(Number(canvas.dataset.left)).toBeGreaterThan(240);
});
