import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as RadixTooltip from "@radix-ui/react-tooltip";
import { useRef } from "react";
import { Button, StatusBar, StatusSelect, WorkspaceShell, type PanelSide } from "@viritura/ui";
import { useStatusBarReveal } from "./useStatusBarReveal";

afterEach(cleanup);

interface ProbeProps {
  enabled?: boolean;
  side?: PanelSide;
  onScoreTap?: () => void;
  onControlTap?: () => void;
}

function Probe({ enabled = true, side, onScoreTap = vi.fn(), onControlTap = vi.fn() }: ProbeProps) {
  const visible = useStatusBarReveal(enabled, side);
  return (
    <>
      <output data-testid="visible">{String(visible)}</output>
      <canvas role="application" aria-label="Score" tabIndex={0} onClick={onScoreTap} />
      <div data-workspace-status-zone>
        <Button onClick={onControlTap}>Control</Button>
      </div>
      <Button onClick={onControlTap}>Transport</Button>
    </>
  );
}

function InnerStatusProbe() {
  const workspace = useRef<HTMLDivElement>(null);
  const visible = useStatusBarReveal(true, "left", workspace);
  return (
    <div ref={workspace}>
      <div data-workspace-status-zone />
      <output data-testid="visible">{String(visible)}</output>
    </div>
  );
}

function touch(target: HTMLElement, startY: number, endY = startY) {
  fireEvent.pointerDown(target, { pointerType: "touch", pointerId: 1, clientX: 100, clientY: startY });
  fireEvent.pointerUp(target, { pointerType: "touch", pointerId: 1, clientX: 100, clientY: endY });
  fireEvent.click(target, { detail: 1, clientX: 100, clientY: endY });
}

function DropdownProbe({ onChange }: { onChange: (value: string) => void }) {
  const visible = useStatusBarReveal();
  return (
    <RadixTooltip.Provider>
      <output data-testid="visible">{String(visible)}</output>
      <WorkspaceShell
        statusVisible={visible}
        statusBar={
          <StatusBar
            right={
              <StatusSelect
                value="spread"
                onChange={onChange}
                ariaLabel="View mode"
                options={[
                  { value: "page", label: "Page" },
                  { value: "spread", label: "Spread" },
                ]}
              />
            }
          />
        }
      />
    </RadixTooltip.Provider>
  );
}

describe("status bar reveal", () => {
  it("keeps the status zone open while moving up the dropdown beyond the reveal area", () => {
    const onChange = vi.fn();
    render(<DropdownProbe onChange={onChange} />);
    fireEvent.mouseMove(window, { clientY: window.innerHeight - 20 });
    const trigger = screen.getByRole("button", { name: "View mode" });
    const zone = trigger.closest("[data-workspace-status-zone]");
    fireEvent.click(trigger);
    const page = screen.getByRole("option", { name: "Page" });
    fireEvent.mouseMove(page, { clientY: window.innerHeight - 180 });
    expect(screen.getByTestId("visible").textContent).toBe("false");
    expect(zone?.querySelector('[data-state="open"]')).not.toBeNull();

    fireEvent.click(page);
    expect(onChange).toHaveBeenCalledWith("page");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(zone?.querySelector('[data-state="open"]')).toBeNull();
  });

  it("releases the status zone when the dropdown is dismissed", () => {
    render(<DropdownProbe onChange={vi.fn()} />);
    const trigger = screen.getByRole("button", { name: "View mode" });
    const zone = trigger.closest("[data-workspace-status-zone]");
    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(zone?.querySelector('[data-state="open"]')).toBeNull();

    fireEvent.click(trigger);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(zone?.querySelector('[data-state="open"]')).toBeNull();
  });

  it("starts hidden and follows mouse proximity and document exit", () => {
    render(<Probe />);
    expect(screen.getByTestId("visible").textContent).toBe("false");
    fireEvent.mouseMove(window, { clientY: window.innerHeight - 119 });
    expect(screen.getByTestId("visible").textContent).toBe("true");
    fireEvent.mouseMove(window, { clientY: window.innerHeight - 120 });
    expect(screen.getByTestId("visible").textContent).toBe("false");
    fireEvent.mouseMove(window, { clientY: window.innerHeight - 1 });
    fireEvent.mouseLeave(document);
    expect(screen.getByTestId("visible").textContent).toBe("false");
  });

  it("reveals at the selected side instead of the bottom edge", () => {
    const view = render(<Probe side="right" />);
    fireEvent.mouseMove(window, { clientX: 120, clientY: window.innerHeight - 1 });
    expect(screen.getByTestId("visible").textContent).toBe("false");
    fireEvent.mouseMove(window, { clientX: window.innerWidth - 1, clientY: 200 });
    expect(screen.getByTestId("visible").textContent).toBe("true");

    view.rerender(<Probe side="left" />);
    expect(screen.getByTestId("visible").textContent).toBe("false");
    fireEvent.mouseMove(window, { clientX: 1, clientY: 200 });
    expect(screen.getByTestId("visible").textContent).toBe("true");
  });

  it("can reveal the bar directly when a panel sits between it and the edge", () => {
    const { container } = render(<InnerStatusProbe />);
    const zone = container.querySelector("[data-workspace-status-zone]")!;
    vi.spyOn(zone, "getBoundingClientRect").mockReturnValue(new DOMRect(300, 10, 116, 500));

    fireEvent.mouseMove(window, { clientX: 350, clientY: 200 });
    expect(screen.getByTestId("visible").textContent).toBe("true");
    fireEvent.mouseMove(window, { clientX: 500, clientY: 200 });
    expect(screen.getByTestId("visible").textContent).toBe("false");
  });

  it("consumes the initial touch reveal tap, allows controls, and hides on a tap away", () => {
    const onScoreTap = vi.fn();
    const onControlTap = vi.fn();
    render(<Probe onScoreTap={onScoreTap} onControlTap={onControlTap} />);
    touch(screen.getByRole("application", { name: "Score" }), window.innerHeight - 30);
    expect(screen.getByTestId("visible").textContent).toBe("true");
    expect(onScoreTap).not.toHaveBeenCalled();
    touch(screen.getByText("Control"), window.innerHeight - 30);
    expect(onControlTap).toHaveBeenCalledOnce();
    touch(screen.getByRole("application", { name: "Score" }), 100);
    expect(screen.getByTestId("visible").textContent).toBe("false");
    expect(onScoreTap).toHaveBeenCalledOnce();
  });

  it("does not mistake a swipe or cancelled gesture for a reveal tap", () => {
    render(<Probe />);
    const score = screen.getByRole("application", { name: "Score" });
    touch(score, window.innerHeight - 60, window.innerHeight - 10);
    expect(screen.getByTestId("visible").textContent).toBe("false");
    fireEvent.pointerDown(score, { pointerType: "touch", pointerId: 1, clientY: window.innerHeight - 10 });
    fireEvent.pointerCancel(score, { pointerType: "touch", pointerId: 1 });
    fireEvent.click(score, { detail: 1, clientY: window.innerHeight - 10 });
    expect(screen.getByTestId("visible").textContent).toBe("false");
  });

  it("does not consume visible controls kept accessible by focus or an open popover", () => {
    const onControlTap = vi.fn();
    render(<Probe onControlTap={onControlTap} />);
    touch(screen.getByText("Control"), window.innerHeight - 20);
    expect(onControlTap).toHaveBeenCalledOnce();
  });

  it("allows touch controls outside the status zone on the initial reveal tap", () => {
    const onControlTap = vi.fn();
    render(<Probe onControlTap={onControlTap} />);
    touch(screen.getByText("Transport"), window.innerHeight - 20);
    expect(onControlTap).toHaveBeenCalledOnce();
    expect(screen.getByTestId("visible").textContent).toBe("true");
  });

  it("disables and removes its listeners", () => {
    const view = render(<Probe />);
    view.rerender(<Probe enabled={false} />);
    fireEvent.mouseMove(window, { clientY: window.innerHeight - 1 });
    touch(screen.getByRole("application", { name: "Score" }), window.innerHeight - 1);
    expect(screen.getByTestId("visible").textContent).toBe("false");
  });
});
