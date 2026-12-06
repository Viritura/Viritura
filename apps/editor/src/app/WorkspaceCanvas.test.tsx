import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { WorkspaceInsets } from "@viritura/ui";
import type { ScoreCanvasProps } from "../components/ScoreCanvas";
import { WorkspaceCanvas } from "./WorkspaceCanvas";
import { buildClickMode } from "./buildClickMode";

const capture = vi.hoisted(() => ({ props: undefined as ScoreCanvasProps | undefined }));
vi.mock("../components/ScoreCanvas", () => ({
  ScoreCanvas: (props: ScoreCanvasProps) => {
    capture.props = props;
    return null;
  },
}));

function canvasProps(insets: WorkspaceInsets, overrides: Partial<ScoreCanvasProps> = {}): ScoreCanvasProps {
  renderToStaticMarkup(
    <WorkspaceCanvas
      insets={insets}
      canvasRef={{ current: null }}
      selectedScoreIndex={0}
      expandedCondensingStaves={new Set()}
      viewMode="page"
      onViewportChange={() => undefined}
      onLayoutsChange={() => undefined}
      onPrintOverflowChange={() => undefined}
      canvasProps={{ readerView: { responsive: true }, ...overrides }}
    />,
  );
  if (!capture.props) throw new Error("ScoreCanvas was not rendered");
  return capture.props;
}

describe("workspace reading bounds", () => {
  it("keeps layout bounds stable when controls reveal, while updating overlay clearance", () => {
    const hidden = canvasProps({ left: 280, right: 0, top: 0, bottom: 0 });
    const revealed = canvasProps({ left: 280, right: 0, top: 0, bottom: 56 });
    expect(revealed.layoutSafeArea).toEqual(hidden.layoutSafeArea);
    expect(revealed.layoutSafeArea?.bottom).toBe(12);
    expect(revealed.safeArea?.bottom).toBe(66);
    expect(hidden.safeArea?.bottom).toBe(12);
    const collapsed = canvasProps({ left: 0, right: 0, top: 0, bottom: 56 });
    expect(collapsed.layoutSafeArea?.left).toBeLessThan(hidden.layoutSafeArea?.left ?? 0);
  });

  it("lets Click use the full reading area without allocating space for recovery controls", () => {
    const readingArea = { left: 12, top: 12, right: 12, bottom: 12 };
    const mode = buildClickMode({
      canvasRef: { current: null },
      config: { selectedScoreIndex: 0, viewMode: "page" },
      mnx: "",
      onTogglePanels: () => undefined,
      readerView: { responsive: true },
    });
    const props = canvasProps({ left: 32, right: 0, top: 0, bottom: 56 }, mode.canvasProps);
    expect(props.layoutSafeArea).toEqual(readingArea);
    expect(props.safeArea).toMatchObject({ left: 42, bottom: 66 });
  });
});
