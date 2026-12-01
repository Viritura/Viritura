import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScoreLoading } from "./ScoreLoading";
import { Button } from "@viritura/ui";

describe("score loading feedback", () => {
  it("announces progress without a modal or trapping focus outside the canvas", () => {
    render(
      <>
        <Button>Choose another score</Button>
        <div>
          <ScoreLoading label="Opening large score" />
        </div>
      </>,
    );
    expect(screen.getByRole("status").textContent).toBe("Opening large score");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status").closest('[aria-busy="true"]')).not.toBeNull();
    const button = screen.getByRole("button", { name: "Choose another score" });
    button.focus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.activeElement).toBe(button);
  });
});
