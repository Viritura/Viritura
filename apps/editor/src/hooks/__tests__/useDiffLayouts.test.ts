import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useDiffLayouts } from "../useDiffLayouts";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

const { layoutCalls, getScoreInfo, dispose } = vi.hoisted(() => ({
  layoutCalls: [] as Array<{ json: string; partIndex?: number; pageWidth?: number; result: Deferred<unknown> }>,
  getScoreInfo: vi.fn(),
  dispose: vi.fn(),
}));

vi.mock("@viritura/renderer", () => ({
  createLayoutService: () => ({
    ready: Promise.resolve(true),
    isReady: () => true,
    getScoreInfo,
    engine: {
      computeFullScoreLayout: (json: string, _spatium: number, pageWidth: number) => {
        const result = deferred<unknown>();
        layoutCalls.push({ json, pageWidth, result });
        return result.promise;
      },
      computeLayout: (json: string, partIndex: number, _spatium: number, pageWidth: number) => {
        const result = deferred<unknown>();
        layoutCalls.push({ json, partIndex, pageWidth, result });
        return result.promise;
      },
    },
    dispose,
  }),
  loadMusicFont: () => Promise.resolve(),
  getScoreInfo: vi.fn(),
  wasmComputeFullScoreLayout: vi.fn(),
  wasmComputeLayout: vi.fn(),
  paintCommandsCulled: vi.fn(),
  GlyphAtlas: class {},
}));

describe("useDiffLayouts", () => {
  beforeEach(() => {
    layoutCalls.length = 0;
    getScoreInfo.mockReset().mockResolvedValue({ partCount: 2 });
    dispose.mockClear();
  });

  it("drops intermediate history selections while a layout is in flight", async () => {
    const { rerender, unmount } = renderHook(
      ({ originalText, modifiedText }) =>
        useDiffLayouts({ originalText, modifiedText, useWritten: undefined, oversized: false }),
      { initialProps: { originalText: '{"revision":"a-before"}', modifiedText: '{"revision":"a-after"}' } },
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(layoutCalls.map((call) => call.json)).toEqual(['{"revision":"a-before"}']);

    rerender({ originalText: '{"revision":"b-before"}', modifiedText: '{"revision":"b-after"}' });
    rerender({ originalText: '{"revision":"c-before"}', modifiedText: '{"revision":"c-after"}' });

    await act(async () => {
      layoutCalls[0]!.result.resolve({ width: 1, height: 1, commands: [] });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(layoutCalls.map((call) => call.json)).toEqual(['{"revision":"a-before"}', '{"revision":"c-before"}']);

    await act(async () => {
      layoutCalls[1]!.result.resolve({ width: 1, height: 1, commands: [] });
      await Promise.resolve();
    });
    expect(layoutCalls.map((call) => call.json)).toEqual([
      '{"revision":"a-before"}',
      '{"revision":"c-before"}',
      '{"revision":"c-after"}',
    ]);

    await act(async () => {
      layoutCalls[2]!.result.resolve({ width: 1, height: 1, commands: [] });
      await Promise.resolve();
    });
    const disposalsBeforeUnmount = dispose.mock.calls.length;
    unmount();
    expect(dispose).toHaveBeenCalledTimes(disposalsBeforeUnmount + 1);
  });

  it("reuses the previous after layout without displaying a partial excerpt pair", async () => {
    const revisions = {
      before: '{"revision":"before"}',
      after: '{"revision":"after"}',
      next: '{"revision":"next"}',
    };
    const beforeDl = { width: 100, height: 200, commands: [] };
    const afterDl = { width: 300, height: 400, commands: [] };
    const { result, rerender, unmount } = renderHook(
      ({ originalText, modifiedText }) =>
        useDiffLayouts({ originalText, modifiedText, useWritten: undefined, oversized: false }),
      { initialProps: { originalText: revisions.before, modifiedText: revisions.after } },
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(layoutCalls.map((call) => call.json)).toEqual([revisions.before]);

    await act(async () => {
      layoutCalls[0]!.result.resolve(beforeDl);
      await Promise.resolve();
    });
    expect(layoutCalls.map((call) => call.json)).toEqual([revisions.before, revisions.after]);

    await act(async () => {
      layoutCalls[1]!.result.resolve(afterDl);
      await Promise.resolve();
    });
    rerender({ originalText: revisions.after, modifiedText: revisions.next });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(layoutCalls.map((call) => call.json)).toEqual([revisions.before, revisions.after, revisions.next]);
    expect(result.current).toMatchObject({ pending: true, originalDl: null, modifiedDl: null });

    await act(async () => {
      layoutCalls[2]!.result.resolve({ width: 500, height: 600, commands: [] });
      await Promise.resolve();
    });
    expect(result.current).toMatchObject({
      pending: false,
      originalDl: afterDl,
      modifiedDl: { width: 500, height: 600 },
    });
    unmount();
  });

  it("shares one layout when both sides contain the same score", async () => {
    const text = '{"revision":"same"}';
    const displayList = { width: 100, height: 200, commands: [] };
    const { result, unmount } = renderHook(() =>
      useDiffLayouts({ originalText: text, modifiedText: text, useWritten: undefined, oversized: false }),
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(layoutCalls.map((call) => call.json)).toEqual([text]);

    await act(async () => {
      layoutCalls[0]!.result.resolve(displayList);
      await Promise.resolve();
    });
    expect(result.current.originalDl).toBe(displayList);
    expect(result.current.modifiedDl).toBe(displayList);
    unmount();
  });

  it.each([
    [0, 0],
    [1, 1],
    [2, 2],
    [1, 0],
    [0, 1],
  ])("completes both Review layouts (%i original parts, %i modified parts)", async (originalParts, modifiedParts) => {
    getScoreInfo
      .mockResolvedValueOnce({ partCount: originalParts })
      .mockResolvedValueOnce({ partCount: modifiedParts });
    const originalText = '{"revision":"before"}';
    const modifiedText = '{"revision":"after"}';
    const originalDl = { width: 100, height: 200, commands: [] };
    const modifiedDl = { width: 300, height: 400, commands: [] };
    const { result, unmount } = renderHook(() =>
      useDiffLayouts({ originalText, modifiedText, useWritten: undefined, oversized: false }),
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(layoutCalls.map(({ json, partIndex }) => ({ json, partIndex }))).toEqual([
      { json: originalText, partIndex: originalParts === 1 ? 0 : undefined },
    ]);

    await act(async () => {
      layoutCalls[0]!.result.resolve(originalDl);
      await Promise.resolve();
    });
    expect(layoutCalls.map(({ json, partIndex }) => ({ json, partIndex }))).toEqual([
      { json: originalText, partIndex: originalParts === 1 ? 0 : undefined },
      { json: modifiedText, partIndex: modifiedParts === 1 ? 0 : undefined },
    ]);

    await act(async () => {
      layoutCalls[1]!.result.resolve(modifiedDl);
      await Promise.resolve();
    });
    expect(getScoreInfo.mock.calls).toEqual([[originalText], [modifiedText]]);
    expect(result.current.ready).toBe(true);
    expect(result.current.originalDl).toBe(originalDl);
    expect(result.current.modifiedDl).toBe(modifiedDl);
    unmount();
  });

  it("lays both excerpt sides out at one page width fitted to the full score's justified measures", async () => {
    const bound = (index: number, systemIndex: number, x: number, width: number, prefixWidth: number) => ({
      index,
      staffIndex: 0,
      systemIndex,
      x,
      width,
      prefixWidth,
    });
    const spacing = {
      page: { spatium: 20, pageWidth: 800, pageSetupJson: "{}" },
      excerptPage: { spatium: 20, pageWidth: 800, pageSetupJson: '{"continuous_vertical":true}' },
      referenceText: '{"revision":"full"}',
      measures: [4, 5] as const,
      marginRight: 60,
    };
    const originalText = '{"revision":"excerpt-before"}';
    const modifiedText = '{"revision":"excerpt-after"}';
    const flush = () =>
      act(async () => {
        for (let step = 0; step < 6; step++) await Promise.resolve();
      });
    const { result, unmount } = renderHook(() =>
      useDiffLayouts({ originalText, modifiedText, useWritten: undefined, oversized: false, spacing }),
    );

    await flush();
    layoutCalls[0]!.result.resolve({
      measureBounds: [bound(3, 0, 300, 300, 0), bound(4, 0, 600, 250, 0), bound(5, 1, 60, 330, 70)],
    });
    await flush();
    layoutCalls[1]!.result.resolve({ measureBounds: [bound(0, 0, 60, 200, 50)] });
    await flush();
    const before = { width: 680, height: 100, commands: [] };
    layoutCalls[2]!.result.resolve(before);
    await flush();
    const after = { width: 680, height: 100, commands: [] };
    layoutCalls[3]!.result.resolve(after);
    await flush();

    // Measure 4 keeps 250; measure 5 starts a system, so its 70 clef/key prefix is not content.
    expect(layoutCalls.map(({ json, pageWidth }) => [json, pageWidth])).toEqual([
      [spacing.referenceText, 800],
      [originalText, 800],
      [originalText, 60 + 50 + 250 + 260 + 60],
      [modifiedText, 680],
    ]);
    expect(result.current).toMatchObject({ pending: false, originalDl: before, modifiedDl: after });
    unmount();
  });
});
