import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScoreLoading } from "./ScoreLoading";

describe("score loading feedback", () => {
  it("announces progress and cannot be dismissed while work is pending", () => {
    const { unmount } = render(<ScoreLoading label="Opening large score" />);
    expect(screen.getByRole("status").textContent).toBe("Opening large score");
    expect(screen.getByRole("dialog").querySelector('[aria-busy="true"]')).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeDefined();
    unmount();
  });
});
