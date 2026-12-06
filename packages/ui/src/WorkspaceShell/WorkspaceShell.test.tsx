import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WorkspaceShell } from "./WorkspaceShell";

function bottomInset(statusVisible: boolean, reserveStatusSpace: boolean, hasStatusBar = true): number {
  let bottom = -1;
  renderToStaticMarkup(
    <WorkspaceShell
      statusVisible={statusVisible}
      reserveStatusSpace={reserveStatusSpace}
      statusBar={hasStatusBar ? <span>Status</span> : undefined}
      canvas={(insets) => {
        bottom = insets.bottom;
        return null;
      }}
    />,
  );
  return bottom;
}

describe("WorkspaceShell status inset", () => {
  it("keeps responsive canvas geometry unchanged when the status bar reveals", () => {
    const hidden = bottomInset(false, true);
    expect(hidden).toBeGreaterThan(0);
    expect(bottomInset(true, true)).toBe(hidden);
  });

  it("preserves visibility-dependent insets unless space is reserved", () => {
    expect(bottomInset(false, false)).toBe(0);
    expect(bottomInset(true, false)).toBe(bottomInset(false, true));
    expect(bottomInset(false, true, false)).toBe(0);
  });
});
