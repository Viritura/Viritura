/**
 * useDiffEngine — headless hook that encapsulates the entire MNX diff engine.
 *
 * Manages: WASM init, layout computation, semantic diff tree, measure bounds,
 * synchronized viewport, canvas repaint, focus/selection state, and Monaco
 * editor coordination.
 *
 * Consumers provide `originalJson` and `modifiedJson` strings and get back
 * everything needed to render the diff UI.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { BeforeMount, editor } from "@viritura/monaco-react";
import {
  computeDisplayListContentBounds,
  computeHorizonPaperGeometry,
  GlyphAtlas,
  PerfTracker,
  type DisplayList,
} from "@viritura/renderer";
import { useSyncedViewport } from "./useSyncedViewport";
import { semanticDiff, collectLeaves } from "../diff/semanticDiff";
import type { MnxDocument } from "../diff/semanticDiffHelpers";
import type { DiffNode } from "../diff/semanticDiff";
import { computeMeasureDiff, type MeasureDiffResult } from "../diff/measureDiff";
import { buildLineToMeasureMap, lineToMeasure } from "../diff/lineToMeasure";
import { computeMeasureBounds } from "../diff/measureBounds";
import { computeElementDiff } from "../diff/elementDiff";
import type { ExcerptSpacing } from "../diff/excerptSpacing";
import type { FitRegion } from "../viewport";
import { configureMnxJsonDiagnostics, loadMnxSchema } from "../lib/monacoMnxSchema";
import {
  ATLAS_FONT_SIZE,
  type FocusRect,
  findMeasureLine,
  computeAllMeasureRects,
  computeDiffFocusRect,
} from "./useDiffEngineHelpers";
import { useCanvasRepaint, useCanvasMeasureClick, useSplitterDrag } from "./useDiffEngineSubHooks";
import { useDiffLayouts } from "./useDiffLayouts";

// ─── Hook ────────────────────────────────────────────────────────

/**
 * Upper bound (in **content** characters, per side) on the MNX the diff engine
 * will attempt to process. Above this the Review view eagerly parses each
 * string several times and lays out the full score for both sides, which
 * produces display lists large enough to exhaust the browser tab's memory
 * — an unrecoverable crash rather than a catchable exception. Past the cap
 * we surface a graceful "too large to diff" state instead.
 *
 * The cap is measured against the *content* size (whitespace stripped), NOT
 * the raw string length. The Review view receives the MNX pretty-printed
 * (2-space indent), which inflates the source ~3× with cosmetic whitespace
 * (e.g. a ~8 MB orchestral score becomes ~24 M chars). That whitespace does
 * not affect the parsed-object memory that actually drives the OOM risk, so
 * measuring the raw pretty length made the guard fire ~3× too early — a score
 * that lays out and plays fine in the editor was refused a diff purely because
 * it was indented. ~16 M content chars covers very large orchestral scores
 * (Rhapsody in Blue: 510 measures, 33 parts ≈ 8 M) with headroom, while still
 * guarding against pathological multi-megabyte imports.
 */
const MAX_DIFF_CONTENT_CHARS = 16_000_000;

/**
 * Whether a (possibly pretty-printed) JSON string's *content* — its
 * non-whitespace character count — exceeds `cap`. The raw length is an upper
 * bound on content, so small inputs short-circuit without scanning; larger
 * ones are scanned with an early exit the moment the running content count
 * passes `cap`. This keeps the common case O(1) and the worst case a single
 * cheap pass off the typing hot path (it runs on the deferred values).
 *
 * Exported for unit testing the size guard in isolation.
 */
export function contentExceedsCap(s: string, cap: number): boolean {
  if (s.length <= cap) return false; // content ≤ raw length, so cannot exceed
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    // Skip ASCII whitespace (space, tab, LF, CR) — the only chars pretty-print
    // adds. In-string spaces are content but negligible vs. JSON indentation.
    if (c !== 32 && c !== 9 && c !== 10 && c !== 13) {
      count++;
      if (count > cap) return true;
    }
  }
  return false;
}

export interface UseDiffEngineOptions {
  originalJson: string;
  modifiedJson: string;
  /** Presentation-only override applied to both diff canvases. */
  useWritten?: boolean;
  /** Whether Monaco source comparison is currently visible. */
  showSource?: boolean;
  /** Page-mode spacing for excerpts; complete documents use horizon layout. */
  spacing?: ExcerptSpacing;
  /** Measures shown only for context on each side, washed toward the paper colour. */
  contextMeasures?: { original: ReadonlySet<number>; modified: ReadonlySet<number> };
}

export interface UseDiffEngineResult {
  // State
  originalText: string;
  modifiedText: string;
  wasmReady: boolean;
  layoutError: string | null;
  layoutPending: boolean;
  diffTree: DiffNode | null;
  leafCount: number;
  measureDiff: MeasureDiffResult | null;
  focusedMeasure: number | null;
  selectedDiffNode: DiffNode | null;
  originalDl: DisplayList | null;
  modifiedDl: DisplayList | null;
  /** True when the input exceeds the size the diff engine can safely process. */
  oversized: boolean;
  isViewportDragging: boolean;
  viewport: { scrollX: number; scrollY: number; zoom: number };

  // View mode
  viewMode: "side" | "inline";
  setViewMode: (mode: "side" | "inline") => void;
  diffMode: "full" | "snippets";
  setDiffMode: (mode: "full" | "snippets") => void;
  showSource: boolean;

  // Splitter
  splitPercent: number;
  handleSplitterMouseDown: (e: React.MouseEvent) => void;

  // Zoom
  setZoom: (zoom: number) => void;
  /** Fit a content region's width to the panes; height scrolls. */
  fitToRegion: (region: FitRegion, minZoom: number, maxZoom: number) => void;

  // Refs (consumers attach to DOM)
  leftCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  rightCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  leftContainerRef: React.RefObject<HTMLDivElement | null>;
  rightContainerRef: React.RefObject<HTMLDivElement | null>;

  // Monaco integration
  handleBeforeMount: BeforeMount;
  handleEditorMount: (diffEditor: editor.IStandaloneDiffEditor) => void;

  // Selection handlers
  handleNodeSelect: (node: DiffNode) => void;
  setFocusedMeasure: (idx: number | null) => void;
}

// eslint-disable-next-line max-lines-per-function -- diff-pane state hook: 8 useState (text/view/mode/wasm-ready/focus/selection/...) + 5 useEffect coordinating WASM init, diff parsing, focus mgmt, and node selection. Each effect reads multiple state slices; lifting them to sibling hooks would force the same slices to be re-threaded back through deps.
export function useDiffEngine({
  originalJson,
  modifiedJson,
  useWritten,
  showSource = true,
  spacing,
  contextMeasures,
}: UseDiffEngineOptions): UseDiffEngineResult {
  const originalText = originalJson;
  const modifiedText = modifiedJson;
  const [viewMode, setViewMode] = useState<"side" | "inline">("side");
  const [diffMode, setDiffMode] = useState<"full" | "snippets">("snippets");
  const [focusedMeasure, setFocusedMeasure] = useState<number | null>(null);
  const [selectedDiffNode, setSelectedDiffNode] = useState<DiffNode | null>(null);
  const [splitPercent, setSplitPercent] = useState(50);

  const diffEditorRef = useRef<editor.IStandaloneDiffEditor | null>(null);
  const monacoRef = useRef<Parameters<BeforeMount>[0] | null>(null);
  const mnxSchemaRef = useRef<Record<string, unknown> | null>(null);
  const glyphAtlasRef = useRef<GlyphAtlas | null>(null);
  const leftCanvasRef = useRef<HTMLCanvasElement>(null);
  const rightCanvasRef = useRef<HTMLCanvasElement>(null);
  const leftPerfRef = useRef(new PerfTracker());
  const rightPerfRef = useRef(new PerfTracker());

  // Defer the JSON strings for the expensive derived computations (semantic
  // diff, measure diff, layout). The Monaco editor stays bound to the
  // urgent `originalText` / `modifiedText`, but the heavy diff/layout
  // chain reads the deferred copies so background work can be preempted
  // by further typing. See https://react.dev/reference/react/useDeferredValue.
  const deferredOriginalText = useDeferredValue(originalText);
  const deferredModifiedText = useDeferredValue(modifiedText);

  // Guard against multi-megabyte imports that would OOM the tab when the
  // diff engine parses each string several times and lays out the full
  // score for both sides. Measured against *content* size (whitespace
  // stripped) so the inputs' pretty-print indentation (~3×) does not trip the
  // guard prematurely. Above the cap we skip all heavy work and let consumers
  // render a "too large to diff" message instead.
  const oversized = useMemo(
    () =>
      contentExceedsCap(deferredOriginalText, MAX_DIFF_CONTENT_CHARS) ||
      contentExceedsCap(deferredModifiedText, MAX_DIFF_CONTENT_CHARS),
    [deferredOriginalText, deferredModifiedText],
  );

  const parsedDocuments = useMemo(() => {
    if (oversized || (!deferredOriginalText && !deferredModifiedText)) return null;
    try {
      type ParsedDocument = MnxDocument & Parameters<typeof computeMeasureDiff>[0];
      return {
        original: JSON.parse(deferredOriginalText || "{}") as ParsedDocument,
        modified: JSON.parse(deferredModifiedText || "{}") as ParsedDocument,
      };
    } catch {
      return null;
    }
  }, [oversized, deferredOriginalText, deferredModifiedText]);

  const measureDiff: MeasureDiffResult | null = useMemo(() => {
    if (!parsedDocuments) return null;
    return computeMeasureDiff(parsedDocuments.original, parsedDocuments.modified);
  }, [parsedDocuments]);

  const originalLineMap = useMemo(() => {
    if (!showSource || oversized || !deferredOriginalText) return [];
    try {
      return buildLineToMeasureMap(deferredOriginalText);
    } catch {
      return [];
    }
  }, [showSource, oversized, deferredOriginalText]);
  const modifiedLineMap = useMemo(() => {
    if (!showSource || oversized || !deferredModifiedText) return [];
    try {
      return buildLineToMeasureMap(deferredModifiedText);
    } catch {
      return [];
    }
  }, [showSource, oversized, deferredModifiedText]);

  const diffTree: DiffNode | null = useMemo(() => {
    if (!parsedDocuments) return null;
    return semanticDiff(parsedDocuments.original, parsedDocuments.modified);
  }, [parsedDocuments]);

  const {
    ready: wasmReady,
    error: layoutError,
    pending,
    originalDl: laidOutOriginal,
    modifiedDl: laidOutModified,
  } = useDiffLayouts({
    originalText: deferredOriginalText,
    modifiedText: deferredModifiedText,
    useWritten,
    oversized,
    spacing,
  });
  const awaitingDeferredText = deferredOriginalText !== originalText || deferredModifiedText !== modifiedText;
  const layoutPending = pending || awaitingDeferredText;
  const originalDl = awaitingDeferredText ? null : laidOutOriginal;
  const modifiedDl = awaitingDeferredText ? null : laidOutModified;
  const notationDiff = useMemo(() => {
    if (!diffTree || diffTree.type === "unchanged" || !parsedDocuments || layoutPending) return null;
    return computeElementDiff(diffTree, parsedDocuments.original, parsedDocuments.modified, originalDl, modifiedDl);
  }, [diffTree, parsedDocuments, layoutPending, originalDl, modifiedDl]);

  // Derived display-list data
  const originalBounds = useMemo(() => (originalDl ? computeMeasureBounds(originalDl) : []), [originalDl]);
  const modifiedBounds = useMemo(() => (modifiedDl ? computeMeasureBounds(modifiedDl) : []), [modifiedDl]);

  const leafCount = useMemo(() => {
    if (!diffTree || diffTree.type === "unchanged") return 0;
    return collectLeaves(diffTree).length;
  }, [diffTree]);

  const originalContentSize = useMemo(() => {
    if (!originalDl) return { width: 0, height: 0 };
    return {
      width: computeDisplayListContentBounds(originalDl).maxX,
      height: computeHorizonPaperGeometry(originalDl).contentHeight,
    };
  }, [originalDl]);
  const modifiedContentSize = useMemo(() => {
    if (!modifiedDl) return { width: 0, height: 0 };
    return {
      width: computeDisplayListContentBounds(modifiedDl).maxX,
      height: computeHorizonPaperGeometry(modifiedDl).contentHeight,
    };
  }, [modifiedDl]);

  // Viewport
  const {
    viewport,
    leftContainerRef,
    rightContainerRef,
    isDragging: isViewportDragging,
    setZoom,
    fitToRegion,
    scrollTo,
  } = useSyncedViewport({
    leftContentWidth: originalContentSize.width,
    leftContentHeight: originalContentSize.height,
    rightContentWidth: modifiedContentSize.width,
    rightContentHeight: modifiedContentSize.height,
  });

  // Glyph atlas
  useEffect(() => {
    if (!wasmReady || typeof OffscreenCanvas === "undefined") return;
    try {
      const atlas = new GlyphAtlas({
        fontSize: ATLAS_FONT_SIZE,
        deviceScale: window.devicePixelRatio || 1,
        atlasWidth: 4096,
        atlasHeight: 4096,
      });
      atlas.build();
      glyphAtlasRef.current = atlas;
    } catch {
      /* fallback */
    }
    return () => {
      glyphAtlasRef.current = null;
    };
  }, [wasmReady]);

  // MNX schema
  useEffect(() => {
    if (!showSource) return;
    loadMnxSchema().then((schema) => {
      mnxSchemaRef.current = schema;
      if (monacoRef.current) configureMnxJsonDiagnostics(monacoRef.current, schema);
    });
  }, [showSource]);

  const handleBeforeMount: BeforeMount = useCallback((monaco) => {
    monacoRef.current = monaco;
    configureMnxJsonDiagnostics(monaco, mnxSchemaRef.current);
  }, []);

  // Measure focus rects
  const [origMeasureRects, modMeasureRects] = useMemo(() => {
    if (!diffTree || !parsedDocuments) return [new Map<number, FocusRect>(), new Map<number, FocusRect>()];
    return [
      originalDl
        ? computeAllMeasureRects(diffTree, originalDl, originalBounds, parsedDocuments.original, modifiedDl, "original")
        : new Map<number, FocusRect>(),
      modifiedDl
        ? computeAllMeasureRects(diffTree, modifiedDl, modifiedBounds, parsedDocuments.modified, originalDl, "modified")
        : new Map<number, FocusRect>(),
    ];
  }, [originalDl, modifiedDl, diffTree, originalBounds, modifiedBounds, parsedDocuments]);

  const originalFocusRect = useMemo(() => {
    if (!parsedDocuments) return null;
    return computeDiffFocusRect(
      selectedDiffNode,
      originalDl,
      originalBounds,
      parsedDocuments.original,
      modifiedDl,
      "original",
    );
  }, [selectedDiffNode, originalDl, originalBounds, parsedDocuments, modifiedDl]);
  const modifiedFocusRect = useMemo(() => {
    if (!parsedDocuments) return null;
    return computeDiffFocusRect(
      selectedDiffNode,
      modifiedDl,
      modifiedBounds,
      parsedDocuments.modified,
      originalDl,
      "modified",
    );
  }, [selectedDiffNode, modifiedDl, modifiedBounds, parsedDocuments, originalDl]);

  // Repaint canvases
  useCanvasRepaint({
    canvasRef: leftCanvasRef,
    containerRef: leftContainerRef,
    dl: originalDl,
    side: "original",
    bounds: originalBounds,
    notationDiff: notationDiff?.original,
    contextMeasures: contextMeasures?.original,
    measureDiff,
    focusedMeasure,
    focusRect: originalFocusRect ?? (focusedMeasure === null ? null : (origMeasureRects.get(focusedMeasure) ?? null)),
    viewport,
    perfRef: leftPerfRef,
    glyphAtlasRef,
  });
  useCanvasRepaint({
    canvasRef: rightCanvasRef,
    containerRef: rightContainerRef,
    dl: modifiedDl,
    side: "modified",
    bounds: modifiedBounds,
    notationDiff: notationDiff?.modified,
    contextMeasures: contextMeasures?.modified,
    measureDiff,
    focusedMeasure,
    focusRect: modifiedFocusRect ?? (focusedMeasure === null ? null : (modMeasureRects.get(focusedMeasure) ?? null)),
    viewport,
    perfRef: rightPerfRef,
    glyphAtlasRef,
  });

  // Scroll to measure
  const scrollToMeasure = useCallback(
    (measureIndex: number, preferredRect?: FocusRect | null) => {
      const mb =
        modifiedBounds.find((bound) => bound.measureIndex === measureIndex) ??
        originalBounds.find((bound) => bound.measureIndex === measureIndex);
      if (!preferredRect && !mb) return;
      const centerX = preferredRect ? preferredRect.x + preferredRect.w / 2 : (mb!.xStart + mb!.xEnd) / 2;
      const centerY = preferredRect ? preferredRect.y + preferredRect.h / 2 : (mb!.yStart + mb!.yEnd) / 2;
      const containerWidth = leftContainerRef.current?.clientWidth ?? 400;
      const containerHeight = leftContainerRef.current?.clientHeight ?? 300;
      scrollTo(
        Math.max(0, centerX - containerWidth / (2 * viewport.zoom)),
        Math.max(0, centerY - containerHeight / (2 * viewport.zoom)),
      );
      setFocusedMeasure(measureIndex);
    },
    [originalBounds, modifiedBounds, viewport, scrollTo, leftContainerRef],
  );

  useCanvasMeasureClick({
    leftContainerRef,
    rightContainerRef,
    originalBounds,
    modifiedBounds,
    viewport,
    diffTree,
    setFocusedMeasure,
    setSelectedDiffNode,
  });

  // Node selection handler (from tree sidebar)
  const handleNodeSelect = useCallback(
    (node: DiffNode) => {
      setSelectedDiffNode(node);
      const partsMeasureMatch = node.path.match(/parts\[(\d+)\]\.measures\[(\d+)\]/);
      const globalMeasureMatch = node.path.match(/global\.measures\[(\d+)\]/);
      let partIndex = -1;
      let measureIndex: number | null = null;
      if (partsMeasureMatch?.[1] != null && partsMeasureMatch[2] != null) {
        partIndex = Number(partsMeasureMatch[1]);
        measureIndex = Number(partsMeasureMatch[2]);
      } else if (globalMeasureMatch?.[1] != null) {
        measureIndex = Number(globalMeasureMatch[1]);
      }
      if (measureIndex != null) {
        const focusRect =
          (parsedDocuments
            ? computeDiffFocusRect(node, modifiedDl, modifiedBounds, parsedDocuments.modified, originalDl, "modified")
            : null) ??
          (parsedDocuments
            ? computeDiffFocusRect(node, originalDl, originalBounds, parsedDocuments.original, modifiedDl, "original")
            : null);
        scrollToMeasure(measureIndex, focusRect);
        const ed = diffEditorRef.current;
        if (showSource && ed) {
          const modEditor = ed.getModifiedEditor();
          const lineNumber = findMeasureLine(modifiedText, partIndex, measureIndex);
          if (lineNumber > 0) {
            modEditor.revealLineInCenter(lineNumber);
            modEditor.setPosition({ lineNumber, column: 1 });
          }
        }
      }
    },
    [
      scrollToMeasure,
      modifiedText,
      originalText,
      modifiedDl,
      originalDl,
      modifiedBounds,
      originalBounds,
      parsedDocuments,
      showSource,
    ],
  );

  // Monaco editor mount
  const handleEditorMount = useCallback(
    (diffEditor: editor.IStandaloneDiffEditor) => {
      diffEditorRef.current = diffEditor;
      const modEditor = diffEditor.getModifiedEditor();
      const origEditor = diffEditor.getOriginalEditor();
      modEditor.onDidChangeCursorPosition((e: { position: { lineNumber: number } }) => {
        const loc = lineToMeasure(modifiedLineMap, e.position.lineNumber);
        if (loc) scrollToMeasure(loc.measureIndex);
      });
      origEditor.onDidChangeCursorPosition((e: { position: { lineNumber: number } }) => {
        const loc = lineToMeasure(originalLineMap, e.position.lineNumber);
        if (loc) scrollToMeasure(loc.measureIndex);
      });
    },
    [originalLineMap, modifiedLineMap, scrollToMeasure],
  );

  // Re-attach cursor listeners when line maps change
  useEffect(() => {
    const diffEditor = diffEditorRef.current;
    if (!diffEditor) return;
    const modDisposable = diffEditor
      .getModifiedEditor()
      .onDidChangeCursorPosition((e: { position: { lineNumber: number } }) => {
        const loc = lineToMeasure(modifiedLineMap, e.position.lineNumber);
        if (loc) scrollToMeasure(loc.measureIndex);
      });
    const origDisposable = diffEditor
      .getOriginalEditor()
      .onDidChangeCursorPosition((e: { position: { lineNumber: number } }) => {
        const loc = lineToMeasure(originalLineMap, e.position.lineNumber);
        if (loc) scrollToMeasure(loc.measureIndex);
      });
    return () => {
      modDisposable.dispose();
      origDisposable.dispose();
    };
  }, [originalLineMap, modifiedLineMap, scrollToMeasure]);

  // Splitter drag
  const { handleSplitterMouseDown } = useSplitterDrag(splitPercent, setSplitPercent);

  return {
    originalText,
    modifiedText,
    wasmReady,
    layoutError,
    layoutPending,
    diffTree,
    leafCount,
    measureDiff,
    focusedMeasure,
    selectedDiffNode,
    originalDl,
    modifiedDl,
    oversized,
    isViewportDragging,
    viewport,
    viewMode,
    setViewMode,
    diffMode,
    setDiffMode,
    showSource,
    splitPercent,
    handleSplitterMouseDown,
    setZoom,
    fitToRegion,
    leftCanvasRef,
    rightCanvasRef,
    leftContainerRef,
    rightContainerRef,
    handleBeforeMount,
    handleEditorMount,
    handleNodeSelect,
    setFocusedMeasure,
  };
}
