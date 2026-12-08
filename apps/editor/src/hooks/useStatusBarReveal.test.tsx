import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "@viritura/ui";
import { useStatusBarReveal } from "./useStatusBarReveal";

afterEach(cleanup);

interface ProbeProps {
  enabled?: boolean;
  onScoreTap?: () => void;
  onControlTap?: () => void;
}

function Probe({ enabled = true, onScoreTap = vi.fn(), onControlTap = vi.fn() }: ProbeProps) {
  const visible = useStatusBarReveal(enabled);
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

function touch(target: HTMLElement, startY: number, endY = startY) {
  fireEvent.pointerDown(target, { pointerType: "touch", pointerId: 1, clientX: 100, clientY: startY });
  fireEvent.pointerUp(target, { pointerType: "touch", pointerId: 1, clientX: 100, clientY: endY });
  fireEvent.click(target, { detail: 1, clientX: 100, clientY: endY });
}

describe("status bar reveal", () => {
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
