import { describe, expect, it, vi } from "vitest";
import type React from "react";
import type { DisplayList } from "@viritura/renderer";
import { recordRenderedStaffSources } from "../renderedStaffSources";

import {
  handleCanvasClickImpl,
  handleCanvasMouseDownImpl,
  handleCanvasMouseUpImpl,
  handleCanvasMouseMoveImpl,
  handleCanvasPointerCancelImpl,
  type CanvasHandlerCtx,
} from "../canvasHandlers";

function context() {
  const clearSelection = vi.fn();
  const selectMeasure = vi.fn();
  const ctx = {
    viewport: { zoom: 1, scrollX: 0, scrollY: 0 },
    viewMode: "horizon",
    selectedIds: null,
    performanceOverlayEnabled: false,
    canvasRef: {
      current: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      } as HTMLCanvasElement,
    },
    spatialIndexRef: {
      current: {
        hitTest: () => null,
        findNearest: () => null,
      },
    },
    displayListRef: {
      current: {
        width: 800,
        height: 600,
        commands: [],
        measureBounds: [
          {
            index: 2,
            partIndex: 0,
            staffIndex: 0,
            x: 100,
            y: 100,
            width: 200,
            height: 48,
            prefixWidth: 0,
            totalBeats: 4,
            beatAnchors: [],
          },
        ],
      } as DisplayList,
    },
    displayListVersionRef: { current: 1 },
    perfTrackerRef: { current: { handleClick: () => false } },
    dragOccurredRef: { current: false },
    mouseDownPosRef: { current: null },
    panPointerIdRef: { current: null },
    dragLockRef: { current: false },
    spannerDragRef: { current: null },
    slurHandleDragRef: { current: null },
    textExpressionDragRef: { current: null },
    interactionModeRef: { current: "write" },
    selectedSlurIdRef: { current: null },
    pageSetupRef: { current: { margins: { left: 10 } } },
    partIdByIndexRef: { current: ["visible"] },
    engraveAdornmentsRef: { current: undefined },
    engraveBarlineHoverRef: { current: null },
    engraveEyeHoverIdRef: { current: null },
    engraveGhostRailHoverIdRef: { current: null },
    hoverSlurHandleKeyRef: { current: null },
    repaintRef: { current: vi.fn() },
    onEngraveStaffEyeClickRef: { current: vi.fn() },
    onOpenGhostRailPopoverRef: { current: vi.fn() },
    onEngraveEmptyClickRef: { current: vi.fn() },
    onEngraveBarlineHoverRef: { current: vi.fn() },
    startEngraveHoverFade: vi.fn(),
    setEngraveHoverCursor: vi.fn(),
    setSelectedSlurId: vi.fn(),
    docScoreRef: { current: null },
    clearSelection,
    selectMeasure,
  } as unknown as CanvasHandlerCtx;
  return { ctx, clearSelection, selectMeasure };
}

function pointerEvent(
  button: number,
  pointerId: number,
  target: Pick<HTMLCanvasElement, "setPointerCapture" | "hasPointerCapture" | "releasePointerCapture">,
) {
  return {
    button,
    pointerId,
    preventDefault: vi.fn(),
    currentTarget: target,
  } as unknown as React.PointerEvent<HTMLCanvasElement>;
}

describe("ScoreCanvas pointer behavior", () => {
  it("reports all rendered sources for a plain staff click, but not a modifier click or an unresolved staff", () => {
    const { ctx } = context();
    ctx.onStaffSelect = vi.fn();
    const display = ctx.displayListRef.current!;
    const bound = display.measureBounds![0]!;
    bound.sourcePartIndices = [0, 1];
    const score = {
      mnx: { version: 1 as const },
      global: { measures: [] },
      parts: [
        { id: "fl", name: "Flute", measures: [] },
        { id: "ob", name: "Oboe", measures: [] },
      ],
    };
    recordRenderedStaffSources(display, score);
    const click = { clientX: 180, clientY: 125 } as React.MouseEvent<HTMLCanvasElement>;
    handleCanvasClickImpl(click, ctx);
    expect(ctx.onStaffSelect).toHaveBeenCalledWith(["fl", "ob"]);
    handleCanvasClickImpl({ ...click, ctrlKey: true }, ctx);
    bound.sourcePartIndices = [0, 99];
    recordRenderedStaffSources(display, score);
    handleCanvasClickImpl(click, ctx);
    expect(ctx.onStaffSelect).toHaveBeenCalledTimes(1);
  });
  it.each([
    { isMulti: false, radius: 16 },
    { isMulti: true, radius: 26 },
  ])("agrees on ghost rail hover/click boundaries (multi: $isMulti)", ({ isMulti, radius }) => {
    const { ctx } = context();
    ctx.interactionModeRef.current = "engrave";
    ctx.displayListRef.current!.measureBounds![0]!.measureId = "m2";
    ctx.engraveAdornmentsRef.current = {
      ghostRailGroupProvider: () => [
        {
          id: "rail",
          partIds: isMulti ? ["hidden1", "hidden2"] : ["hidden1"],
          aboveVisiblePartId: "visible",
          belowVisiblePartId: null,
        },
      ],
    };
    // Margin centre = 60; visible staff bottom + fallback rail gap = 178.
    for (const [dx, dy, inside] of [
      [radius, radius, true],
      [-radius, -radius, true],
      [radius + 0.01, 0, false],
      [0, -radius - 0.01, false],
    ] as const) {
      vi.mocked(ctx.onEngraveStaffEyeClickRef.current!).mockClear();
      vi.mocked(ctx.onOpenGhostRailPopoverRef.current!).mockClear();
      const event = {
        clientX: 60 + dx,
        clientY: 178 + dy,
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
      } as React.PointerEvent<HTMLCanvasElement>;
      handleCanvasMouseMoveImpl(event, ctx);
      expect(ctx.engraveGhostRailHoverIdRef.current).toBe(inside ? "rail" : null);
      handleCanvasClickImpl(event, ctx);
      expect(
        vi.mocked(ctx.onEngraveStaffEyeClickRef.current!).mock.calls.length +
          vi.mocked(ctx.onOpenGhostRailPopoverRef.current!).mock.calls.length,
      ).toBe(inside ? 1 : 0);
      expect(ctx.onOpenGhostRailPopoverRef.current).toHaveBeenCalledTimes(inside && isMulti ? 1 : 0);
    }
  });

  it("captures and releases a middle-button pan pointer without starting selection", () => {
    const { ctx, selectMeasure } = context();
    const target = {
      setPointerCapture: vi.fn(),
      hasPointerCapture: vi.fn(() => true),
      releasePointerCapture: vi.fn(),
    };
    const down = pointerEvent(1, 4, target);

    handleCanvasMouseDownImpl(down, ctx);

    expect(down.preventDefault).not.toHaveBeenCalled();
    expect(target.setPointerCapture).toHaveBeenCalledWith(4);
    expect(ctx.panPointerIdRef.current).toBe(4);
    expect(selectMeasure).not.toHaveBeenCalled();

    handleCanvasMouseUpImpl(pointerEvent(1, 4, target), ctx);

    expect(target.releasePointerCapture).toHaveBeenCalledWith(4);
    expect(ctx.panPointerIdRef.current).toBeNull();
  });

  it("cleans up a captured middle-button pan when the pointer is cancelled", () => {
    const { ctx } = context();
    const target = {
      setPointerCapture: vi.fn(),
      hasPointerCapture: vi.fn(() => true),
      releasePointerCapture: vi.fn(),
    };

    handleCanvasMouseDownImpl(pointerEvent(1, 4, target), ctx);
    handleCanvasPointerCancelImpl(pointerEvent(1, 4, target), ctx);

    expect(target.releasePointerCapture).toHaveBeenCalledWith(4);
    expect(ctx.panPointerIdRef.current).toBeNull();
  });

  it("clears selection when blank padding outside a measure is clicked", () => {
    const { ctx, clearSelection, selectMeasure } = context();

    handleCanvasClickImpl(
      {
        clientX: 180,
        clientY: 80,
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
      } as React.MouseEvent<HTMLCanvasElement>,
      ctx,
    );

    expect(clearSelection).toHaveBeenCalledOnce();
    expect(selectMeasure).not.toHaveBeenCalled();
  });
});
