/* eslint-disable max-lines -- component shell after 25+ sibling extractions (canvasHandlers, paintScoreFrame, paintEngraveAdornments, repaintCanvas, computeDisplayList, hitTesting, layoutHelpers, viewportGeometry, ...). The remainder is React glue that does not decompose cleanly: state/ref declarations, useImperativeHandle, prop-mirror refs for engrave callbacks, effect orchestration coordinating WASM/fast-layout/relayout, and JSX. Splitting further would scatter cross-effect dependencies into argument bundles. */
import { computeHorizonPaperGeometry, markPerformance, measurePerformance } from "@viritura/renderer";
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import {
  GlyphAtlas,
  SpatialIndex,
  TileCache,
  getGlobalPerfTracker,
  detectStaves,
  type DisplayList,
  type ScoreInfo,
  type SpannerHandleHit,
  type StickyClefInfo,
  type PatchInfo,
} from "@viritura/renderer";
import type { Note, Score } from "@viritura/core";
import { DEFAULT_PAGE_SETUP } from "@viritura/core";
import type { PageSetup } from "@viritura/core";
// loadMnxFromString removed — we use the Score from DocumentContext directly
import { useViewport } from "../../hooks/useViewport";
import { getLifeSizeZoom, useCalibrationRerender } from "../../zoomScale";
import { useFollowPlayhead } from "../../hooks/useFollowPlayhead";
import { useNoteInput } from "../../store/noteInputStore";
import { useSelection, useSelectionActions } from "../../store/selectionStore";
import { useDocument, useDocumentActions, useDocumentStoreApi } from "../../store/DocumentContext";
import { useThemeStore } from "../../store/themeStore";
import { useDebugSettingsStore } from "../../store/debugSettingsStore";
import { InputCursor, type NoteInputClickInfo } from "../InputCursor";
import { PlayheadOverlay } from "@viritura/playback";
import { FollowPlayheadButton } from "../FollowPlayheadButton";
import { GhostRailOverlay, type GhostRailDescriptor } from "../GhostRailOverlay";
import { CondensedStaffToggles } from "../../condensedStaves";

/** Stable empty set so the overlay's memo isn't invalidated every render. */
const EMPTY_EXPANDED: Set<string> = new Set();
import { latestPlaybackActions, usePlaybackState, useFollowEnabled } from "@viritura/playback";
import { useLayoutDebugStore } from "../../debug/layoutDebugStore";
import { usePaginationDebugStore } from "../../debug/pagination";
import { ContextMenu, type ContextMenuState } from "@viritura/ui";

// Public types live in `./types` and `./imperativeHandle` so this file
// exports only the component (per react-refresh/only-export-components).
export type {
  EngraveBreakMarker,
  EngraveAdornments,
  EngraveStaffEye,
  StaffEyeHit,
  BarlineHit,
  EngraveClickModifiers,
  ScoreCanvasProps,
} from "./types";
export type { ScoreCanvasHandle } from "./imperativeHandle";
import type { ScoreCanvasProps, EngraveAdornments, BarlineHit } from "./types";
import type { ScoreCanvasHandle } from "./imperativeHandle";

import {
  ATLAS_FONT_SIZE,
  SCORE_CANVAS_WRAP_STYLE,
  SCORE_ERROR_STYLE,
  SCORE_ROOT_STYLE,
  SCREEN_READER_ONLY_STYLE,
  scoreCanvasElementStyle,
} from "./constants";

/** Constants for spread layout positioning. */

import { type DerivedGhostRail } from "./engraveAdornments";

import { setLayoutPerfDebug } from "./layoutHelpers";
import { addNoteAtClick } from "./noteInputClickHandler";
import { paintScoreFrame } from "./paintScoreFrame";
import { selectionVoiceIndex } from "./selectionVoice";
import { buildDragSnapPoints as buildDragSnapPointsImpl } from "./dragSnapPoints";
import { commitSpannerDragImpl, resolveTrillLineDragTarget } from "./commitSpannerDrag";
import { planEndingDrag } from "./endingDrag";
import { runFastLayoutAndPaint } from "./fastLayout";
import { computeSelectedIds } from "./computeSelectedIds";
import { useStableIdSet } from "./useStableIdSet";
import { buildScoreCanvasHandle, scrollToMeasure } from "./imperativeHandle";
import { runInitialLoad, contentSizeForMode, scoreViewRelayoutKey } from "./initialLoad";
import { computeDisplayListImpl, prewarmPatchChain } from "./computeDisplayList";
import { initWasmAndFont } from "./initWasmAndFont";
import type { LayoutBackend } from "./layoutBackend";
import {
  beginBackgroundTask,
  endBackgroundTask,
  runBackgroundTask,
  useBackgroundTaskStore,
} from "../../store/backgroundTaskStore";
import { ScoreLoading } from "../ScoreLoading";
import { usePublishRenderedPageCount } from "../textFrames";
import { useEngraveHoverFade } from "./useEngraveHoverFade";
import { useCanvasRepaint } from "./useCanvasRepaint";
import { useFastLayoutCallback, runSecondaryRelayout, useScoreViewRelayout } from "./relayoutEffects";
import { scoreInfoFromScore } from "./scoreInfo";
import { usePlayPauseShortcut } from "./usePlayPauseShortcut";
import { useInputCursorViewportFollow } from "./useInputCursorViewportFollow";
import { useFitToViewZoom, useFitToWidthZoom, useParentNotifications } from "./parentEffects";
import { useRenderedStaffSources } from "./renderedStaffSources";
import { useDocumentScoreRefs } from "./documentScoreRefs";
import { useReaderPageSetup } from "./readerPageSetup";
import {
  handleCanvasClickImpl,
  handleCanvasMouseDownImpl,
  handleCanvasMouseUpImpl,
  handleCanvasMouseMoveImpl,
  handleCanvasMouseLeaveImpl,
  handleCanvasPointerCancelImpl,
  handleCanvasContextMenuImpl,
  type CanvasHandlerCtx,
} from "./canvasHandlers";
import { selectionAnnouncement } from "./selectionAnnouncement";
import { UnsupportedChordOverlay } from "./UnsupportedChordOverlay";
import { ClickCanvasOverlays } from "./clickOverlays";
import { clampReaderScreenScrollY, computeReaderScreenFrames } from "./viewportGeometry";
import { ChordTrack, CHORD_TRACK_INSET, MIN_CHORD_TRACK_INSET_PX, chordTrackScale } from "../ChordTrack";
import { useViewStateStore } from "../../store/viewStateStore";
import { registerJumpToMeasure, useRemoteCollaboratorCursors } from "../../live";
import { useViewportMeasureReport } from "./useViewportMeasureReport";
import { CollaboratorCursorBadges } from "./CollaboratorCursorBadges";
import { ScorelintMarkerLayer } from "./ScorelintMarkerLayer";
import { produce } from "../../score/scoreClone";
import { reanchoredSlurElementId, reanchorSlurInScore } from "../../score/ScoreMutations";

export const ScoreCanvas = forwardRef<ScoreCanvasHandle, ScoreCanvasProps>(
  // eslint-disable-next-line max-lines-per-function, complexity, max-statements -- Component glue: state declarations, refs, effects orchestration, useImperativeHandle, JSX render. Sub-pieces extracted to sibling files (paintScoreFrame, canvasHandlers, noteInputClickHandler, paintEngraveAdornments, repaintCanvas, layoutHelpers, viewportGeometry, hitTesting, engraveAdornments, slurHandles, paperPattern, dragSnapPoints, commitSpannerDrag, fastLayout, layoutEnginePath, selectionStartTime, computeSelectedIds, imperativeHandle, initialLoad, computeDisplayList, initWasmAndFont, useEngraveHoverFade, usePlayPauseShortcut, relayoutEffects, parentEffects).
  function ScoreCanvas(
    {
      partIndex = 0,
      sourcePartIndex,
      keepLayoutBackendAlive = false,
      selectedScoreIndex = 0,
      selectedPartIds,
      onStaffSelect,
      expandedCondensingStaves,
      onToggleCondensedStaff,
      buildSelectionMenuItems,
      onViewportChange,
      onScoreInfoChange,
      onHoverBeat,
      onLayoutsChange,
      onPageCountChange,
      onPrintOverflowChange,
      scorelintMarkers,
      onScorelintMarkerSelect,
      onScorelintMarkerFix,
      viewMode = "horizon",
      initialZoom,
      printPreview = false,
      showHiddenItems = false,
      showChordTrack = false,
      scrollAnchor,
      safeArea,
      layoutSafeArea,
      fitToWidth = false,
      interactionMode = "write",
      onClickMeasure,
      pageSetupOverride: callerPageSetupOverride,
      readerView,
      useWrittenOverride,
      fitToView,
      fitRequest,
      engraveAdornments,
      selectedEngraveMarkerId = null,
      onEngraveBarlineClick,
      onEngraveBarlineHover,
      onEngraveMarkerClick,
      onEngraveEmptyClick,
      onEngraveStaffEyeClick,
      onEngraveSlurShapeEdit,
      onEngraveSlurShapeReset,
      onEngraveSlurReanchor,
      onEngraveSlurSelectionChange,
      onEngraveTextExpressionOffsetEdit,
    },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const selectionStatusId = useId();
    const displayListRef = useRef<DisplayList | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const loadingTask = useBackgroundTaskStore((state) => [...state.tasks].reverse().find((task) => task.blocking));
    const [scoreInfo, setScoreInfo] = useState<string>("");
    const [wasmReady, setWasmReady] = useState(false);
    const backendRef = useRef<LayoutBackend | null>(null);
    const [contentSize, setContentSize] = useState({ width: 0, height: 0 });
    const glyphAtlasRef = useRef<GlyphAtlas | null>(null);
    const [scoreDefinitions, setScoreDefinitions] = useState<string[]>([]);
    const [containerWidth, setContainerWidth] = useState(0);
    const resizeTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const [displayListVersion, setDisplayListVersion] = useState(0);
    const displayListVersionRef = useRef(0);
    const completedLayoutKeyRef = useRef("");
    const pendingViewportRef = useRef<{
      key: string;
      viewport: { zoom: number; scrollX: number; scrollY: number };
    } | null>(null);
    useRenderedStaffSources(displayListRef, displayListVersion, printPreview);
    const spatialIndexRef = useRef<SpatialIndex | null>(null);
    const chordTrackEnabled = useViewStateStore((state) => state.chordTrackEnabled);
    const chordTrackPosition = useViewStateStore((state) => state.chordTrackPosition);
    const chordTrackActive =
      showChordTrack && chordTrackEnabled && viewMode === "horizon" && interactionMode === "write" && !printPreview;
    const perfTrackerRef = useRef(getGlobalPerfTracker());
    const tileCacheRef = useRef(new TileCache());
    /** Cached page setup for margin rendering. */
    const pageSetupRef = useRef<PageSetup>(DEFAULT_PAGE_SETUP);
    /** Cached sticky clef info — recomputed when display list version changes. */
    const stickyClefCacheRef = useRef<{
      version: number;
      info: StickyClefInfo[];
      staves: ReturnType<typeof detectStaves>;
    }>({ version: -1, info: [], staves: [] });
    /** Ref to the latest repaint function to avoid stale closures in effects. */
    const repaintRef = useRef<() => void>(() => {});
    /** Ref to the synchronous paint function for the fast edit path. */
    const paintNowRef = useRef<(forceDirect?: boolean) => void>(() => {});

    // ─── Engrave-mode state (refs to avoid re-binding handlers) ────
    const interactionModeRef = useRef<"write" | "engrave" | "click">(interactionMode);
    interactionModeRef.current = interactionMode;
    const onClickMeasureRef = useRef(onClickMeasure);
    onClickMeasureRef.current = onClickMeasure;
    const engraveAdornmentsRef = useRef<EngraveAdornments | undefined>(engraveAdornments);
    engraveAdornmentsRef.current = engraveAdornments;
    const selectedEngraveMarkerIdRef = useRef<string | null>(selectedEngraveMarkerId);
    selectedEngraveMarkerIdRef.current = selectedEngraveMarkerId;
    const onEngraveBarlineClickRef = useRef(onEngraveBarlineClick);
    onEngraveBarlineClickRef.current = onEngraveBarlineClick;
    const onEngraveBarlineHoverRef = useRef(onEngraveBarlineHover);
    onEngraveBarlineHoverRef.current = onEngraveBarlineHover;
    const onEngraveMarkerClickRef = useRef(onEngraveMarkerClick);
    onEngraveMarkerClickRef.current = onEngraveMarkerClick;
    const onEngraveEmptyClickRef = useRef(onEngraveEmptyClick);
    onEngraveEmptyClickRef.current = onEngraveEmptyClick;
    const onEngraveStaffEyeClickRef = useRef(onEngraveStaffEyeClick);
    onEngraveStaffEyeClickRef.current = onEngraveStaffEyeClick;
    const onEngraveSlurShapeEditRef = useRef(onEngraveSlurShapeEdit);
    onEngraveSlurShapeEditRef.current = onEngraveSlurShapeEdit;
    const onEngraveSlurShapeResetRef = useRef(onEngraveSlurShapeReset);
    onEngraveSlurShapeResetRef.current = onEngraveSlurShapeReset;
    const buildSelectionMenuItemsRef = useRef(buildSelectionMenuItems);
    buildSelectionMenuItemsRef.current = buildSelectionMenuItems;
    const onEngraveSlurReanchorRef = useRef(onEngraveSlurReanchor);
    onEngraveSlurReanchorRef.current = onEngraveSlurReanchor;
    const onEngraveSlurSelectionChangeRef = useRef(onEngraveSlurSelectionChange);
    onEngraveSlurSelectionChangeRef.current = onEngraveSlurSelectionChange;
    const onEngraveTextExpressionOffsetEditRef = useRef(onEngraveTextExpressionOffsetEdit);
    onEngraveTextExpressionOffsetEditRef.current = onEngraveTextExpressionOffsetEdit;
    /** Tracks the barline currently under the pointer in engrave mode (for hover highlight). */
    const engraveBarlineHoverRef = useRef<BarlineHit | null>(null);
    const engraveEyeHoverIdRef = useRef<string | null>(null);
    const engraveGhostRailHoverIdRef = useRef<string | null>(null);
    const engraveHoverFadeTRef = useRef(0);
    const [engraveHoverCursor, setEngraveHoverCursor] = useState(false);

    // Multi-staff ghost-rail popover: lifted out of GhostRailOverlay so the
    // overlay renders a SINGLE controlled popover (no per-rail DOM). The canvas
    // click handler hit-tests the rail ring and pushes the hit rail here; the
    // descriptor is frozen until the popover closes (so toggling a staff
    // visible doesn't collapse the popover under the user).
    const [openGhostRail, setOpenGhostRail] = useState<GhostRailDescriptor | null>(null);
    const onOpenGhostRailPopoverRef = useRef<((rail: DerivedGhostRail) => void) | undefined>(undefined);
    onOpenGhostRailPopoverRef.current = (rail: DerivedGhostRail) => {
      setOpenGhostRail({
        id: rail.id,
        systemMeasureId: rail.systemMeasureId,
        partIds: rail.partIds,
        partLabels: rail.partLabels,
        staffGroups: rail.staffGroups,
        staffGroupLabels: rail.staffGroupLabels,
        staffGroupHasMusic: rail.staffGroupHasMusic,
        cx: rail.cx,
        cy: rail.cy,
      });
    };

    const { startEngraveHoverFade } = useEngraveHoverFade({
      engraveEyeHoverIdRef,
      engraveGhostRailHoverIdRef,
      engraveHoverFadeTRef,
      repaint: () => repaintRef.current?.(),
    });
    const selection = useSelection();
    // Tracks whether a selection is active, read by the fast-layout callback to
    // rebuild the spatial index immediately (not on the typing debounce) so the
    // selection overlay tracks edited geometry instead of lagging one edit
    // behind (e.g. transposing a selected note).
    const selectionActions = useSelectionActions();
    const {
      selectElement,
      selectElements,
      extendSelection,
      toggleSelection,
      selectMeasure,
      extendMeasure,
      clearSelection,
    } = selectionActions;

    useEffect(() => {
      if (!printPreview && !chordTrackActive && selection.kind === "single" && selection.measureAnchor?.chordTrack) {
        selectElement(selection.elementId);
      }
    }, [chordTrackActive, printPreview, selection, selectElement]);

    const {
      state: noteInputState,
      setSlurStart,
      clearSlurStart,
      toggleSlur,
      setLastPitch,
      setCursor,
      setAccidental,
      setRhythmSource,
      toggleNoteInput,
    } = useNoteInput();

    const { mnxJson, score: docScore, dirty, documentGeneration } = useDocument();
    useLayoutEffect(() => {
      markPerformance("viritura:react-score-commit");
    }, [docScore]);
    usePublishRenderedPageCount(
      displayListRef,
      displayListVersion,
      docScore,
      selectedScoreIndex,
      viewMode !== "horizon",
    );
    const { updateScore } = useDocumentActions();
    const documentStore = useDocumentStoreApi();

    // Refs to avoid stale closures in keyboard/click handlers
    const { docScoreRef, partIdByIndexRef } = useDocumentScoreRefs(documentStore, docScore);
    // Latest selection-injection state, mirrored so the deferred patch-chain
    // pre-warm can read it without re-firing the initial-load effect on
    // selection changes.
    const selectedPartIdsRef = useRef(selectedPartIds);
    selectedPartIdsRef.current = selectedPartIds;
    const expandedCondensingStavesRef = useRef(expandedCondensingStaves);
    expandedCondensingStavesRef.current = expandedCondensingStaves;
    const noteInputActiveRef = useRef(noteInputState.active);
    noteInputActiveRef.current = noteInputState.active;
    const selectionRef = useRef(selection);
    selectionRef.current = selection;
    const updateScoreRef = useRef(updateScore);
    updateScoreRef.current = updateScore;
    const setLastPitchRef = useRef(setLastPitch);
    setLastPitchRef.current = setLastPitch;

    // Stable user-interaction sink for the viewport gesture handlers. The
    // follow-playhead controller (created after useViewport, since it needs
    // setScroll) installs its detach handler into this ref.
    const followInteractRef = useRef<() => void>(() => {});
    const handleUserInteract = useCallback(() => {
      pendingViewportRef.current = null;
      followInteractRef.current();
    }, []);
    // Horizontal spreads place the opening page at one page-width, leaving
    // intentional turn space before the first painted page. Exclude that
    // leading blank region from the horizontal scroll cap.
    const contentStartX =
      interactionMode !== "click" &&
      viewMode === "spread-h" &&
      displayListRef.current?.pages &&
      displayListRef.current.pages.length > 0
        ? displayListRef.current.width
        : 0;
    const readingArea = readerView?.responsive ? (layoutSafeArea ?? safeArea) : safeArea;
    const readerFrames = useMemo(() => {
      const displayList = displayListRef.current;
      return displayList && (viewMode === "reader-page" || viewMode === "reader-spread")
        ? computeReaderScreenFrames(displayList, viewMode)
        : [];
      // eslint-disable-next-line react-hooks/exhaustive-deps -- retained display lists can mutate in place.
    }, [displayListVersion, viewMode]);
    const readerLeft = Math.max(0, readingArea?.left ?? 0);
    const readerRight = Math.max(0, readingArea?.right ?? 0);
    const readerTop = Math.max(0, readingArea?.top ?? 0);
    const readerBottom = Math.max(0, readingArea?.bottom ?? 0);
    const constrainReaderScrollY = useCallback(
      (y: number, x: number, width: number, height: number, zoom: number) =>
        clampReaderScreenScrollY(
          readerFrames,
          { x, y, zoom },
          { width, height },
          { left: readerLeft, right: readerRight, top: readerTop, bottom: readerBottom },
        ),
      [readerFrames, readerLeft, readerRight, readerTop, readerBottom],
    );

    useCalibrationRerender();
    const chordDisplayList = chordTrackActive ? displayListRef.current : null;
    const chordPadding = chordDisplayList
      ? {
          height: CHORD_TRACK_INSET * chordTrackScale(chordDisplayList),
          minPx: MIN_CHORD_TRACK_INSET_PX,
        }
      : undefined;
    const { viewport, containerRef, isDragging, resetViewport, setZoom, setScroll, dragLockRef } = useViewport({
      mouseDragEnabled: interactionMode !== "click",
      contentWidth: contentSize.width,
      contentHeight: contentSize.height,
      leadingContent:
        chordTrackPosition === "above" && chordDisplayList && chordPadding
          ? {
              ...chordPadding,
              offset: -computeHorizonPaperGeometry(chordDisplayList).y,
            }
          : undefined,
      trailingContent: chordTrackPosition === "below" ? chordPadding : undefined,
      contentStartX,
      initialZoom,
      lockedZoom: readerView?.responsive ? getLifeSizeZoom() : undefined,
      lockedScrollX: viewMode === "reader-scroll" ? (readingArea ?? {}) : undefined,
      constrainScrollY: readerFrames.length ? constrainReaderScrollY : undefined,
      // Anchor strategy: if the caller supplied an explicit scrollAnchor,
      // use it (Storybook snippets want centered framing). Otherwise pick a
      // sensible default per view mode for the editor:
      //   - print preview: centered both ways (PDF-viewer style)
      //   - horizon: x=start so music begins at the left, y=center so a
      //     single short staff is vertically centered in the viewport
      //   - page/spread: x=start, y=start so the page top-left lands in
      //     a predictable place when it fits inside the viewport
      scrollAnchor:
        scrollAnchor ??
        (printPreview ? "center" : viewMode === "horizon" ? { x: "start", y: "center" } : { x: "start", y: "start" }),
      safeArea,
      onUserInteract: handleUserInteract,
    });
    const pageSetupOverride = useReaderPageSetup({
      readerView,
      pageSetupOverride: callerPageSetupOverride,
      score: docScore,
      scoreIndex: selectedScoreIndex,
      viewMode,
      containerRef,
      zoom: viewport.zoom,
      safeArea: readingArea,
      displayList: displayListRef.current,
      documentGeneration,
    });

    const layoutKey = scoreViewRelayoutKey(
      selectedScoreIndex,
      viewMode,
      scoreDefinitions,
      selectedPartIds,
      expandedCondensingStaves,
      pageSetupOverride,
      sourcePartIndex,
      useWrittenOverride,
    );
    const restoreViewport = useCallback(
      (saved: { zoom: number; scrollX: number; scrollY: number }) => {
        setZoom(saved.zoom);
        setScroll(saved.scrollX, saved.scrollY);
        const displayList = displayListRef.current;
        const targetSize = displayList && contentSizeForMode(displayList, viewMode);
        pendingViewportRef.current =
          displayList &&
          (completedLayoutKeyRef.current !== layoutKey ||
            targetSize?.width !== contentSize.width ||
            targetSize.height !== contentSize.height)
            ? { key: layoutKey, viewport: saved }
            : null;
      },
      [setZoom, setScroll, layoutKey, viewMode, contentSize],
    );
    useEffect(() => {
      const pending = pendingViewportRef.current;
      const displayList = displayListRef.current;
      if (!pending) return;
      if (pending.key !== layoutKey) {
        pendingViewportRef.current = null;
        return;
      }
      if (completedLayoutKeyRef.current !== pending.key || !displayList) return;
      const targetSize = contentSizeForMode(displayList, viewMode);
      if (targetSize.width !== contentSize.width || targetSize.height !== contentSize.height) return;
      pendingViewportRef.current = null;
      setScroll(pending.viewport.scrollX, pending.viewport.scrollY);
    }, [layoutKey, viewMode, contentSize, displayListVersion, setScroll]);

    // Playback state for playhead overlay + keyboard shortcuts
    const playback = usePlaybackState();
    const playbackActions = latestPlaybackActions;

    // Follow-the-playhead: keep the latest viewport in a ref for the per-frame
    // controller, then wire its detach handler back into the viewport gesture
    // sink declared above.
    const viewportRef = useRef(viewport);
    viewportRef.current = viewport;
    const followEnabled = useFollowEnabled();
    const follow = useFollowPlayhead({
      enabled: followEnabled && !printPreview,
      status: playback.status,
      viewMode,
      viewportRef,
      containerRef,
      setScroll,
    });
    followInteractRef.current = follow.onUserInteract;

    useInputCursorViewportFollow({
      active: interactionMode !== "click" && noteInputState.active,
      cursor: noteInputState.cursorPosition,
      score: docScore,
      displayList: displayListRef.current,
      displayListVersion,
      voice: noteInputState.currentVoice,
      viewMode,
      viewport,
      containerRef,
      safeArea,
      setScroll,
    });

    // Keyboard shortcut: Space = play/pause (registered in central registry).
    // Escape no longer stops playback — it's reserved for selection/mode exit
    // (see useEditorKeyboard global Escape binding).
    usePlayPauseShortcut({
      playback,
      playbackActions,
      noteInputActiveRef,
    });

    useImperativeHandle(
      ref,
      () =>
        buildScoreCanvasHandle({
          setZoom: (zoom) => {
            pendingViewportRef.current = null;
            setZoom(zoom);
          },
          setScroll: (x, y) => {
            pendingViewportRef.current = null;
            setScroll(x, y);
          },
          restoreViewport,
          resetViewport: () => {
            pendingViewportRef.current = null;
            resetViewport();
          },
          scoreDefinitions,
          selectedScoreIndex,
          viewport,
          displayListRef,
          spatialIndexRef,
          canvasRef,
          containerRef,
          docScoreRef,
          viewMode,
          readerResponsive: readerView?.responsive,
          safeArea: { top: safeArea?.top, bottom: safeArea?.bottom, left: safeArea?.left, right: safeArea?.right },
        }),
      [
        setZoom,
        setScroll,
        restoreViewport,
        resetViewport,
        scoreDefinitions,
        selectedScoreIndex,
        viewport,
        containerRef,
        docScoreRef,
        viewMode,
        readerView?.responsive,
        safeArea?.top,
        safeArea?.bottom,
        safeArea?.left,
        safeArea?.right,
      ],
    );

    // Notify parent of viewport / score-info / layouts / page-count changes,
    // and auto-shrink the zoom so content fits in the container width.
    useParentNotifications({
      viewport,
      scoreInfo,
      scoreDefinitions,
      displayListRef,
      displayListVersion,
      onViewportChange,
      onScoreInfoChange,
      onLayoutsChange,
      onPageCountChange,
      onPrintOverflowChange,
      pageSetupRef,
      viewMode,
    });
    useFitToViewZoom({
      enabled: readerView?.responsive ? viewMode !== "reader-scroll" : fitToView,
      request: fitRequest,
      preserveZoom: readerView?.responsive === true && viewMode !== "horizon",
      displayListRef,
      displayListVersion,
      containerRef,
      viewport,
      viewMode,
      setZoom,
      setScroll,
      safeArea: readingArea,
    });
    useFitToWidthZoom({
      fitToWidth: readerView?.responsive ? false : fitToWidth,
      containerWidth,
      contentWidth: contentSize.width,
      initialZoom,
      currentZoom: viewport.zoom,
      setZoom,
    });

    // ─── Pitch change callback (for Up/Down arrow keys) ─────
    const _handlePitchChange = useCallback(
      (partIndex: number, measureIndex: number, sequenceIndex: number, eventIndex: number, updatedNotes: Note[]) => {
        const score = docScoreRef.current;
        if (!score) return;
        const newScore = produce(score, (draft) => {
          const event = draft.parts[partIndex]?.measures[measureIndex]?.sequences[sequenceIndex]?.content[eventIndex];
          if (event && "notes" in event && event.notes) {
            event.notes = updatedNotes;
          }
        });
        if (newScore !== score) updateScore(newScore);
      },
      [docScoreRef, updateScore],
    );

    // Keyboard shortcuts are handled by useEditorKeyboard in App.tsx

    // ─── Note input click handler ─────────────────
    const handleNoteInputClick = useCallback(
      (info: NoteInputClickInfo) => {
        const score = docScoreRef.current;
        if (!score) return;
        addNoteAtClick({
          info,
          score,
          noteInputState,
          spatialIndex: spatialIndexRef.current,
          displayList: displayListRef.current,
          selectedScoreIndex,
          updateScore,
          setCursor,
          setLastPitch,
          setAccidental,
          setRhythmSource,
          setSlurStart,
          clearSlurStart,
          toggleSlur,
          playbackActions,
        });
      },
      [
        docScoreRef,
        noteInputState,
        updateScore,
        setSlurStart,
        clearSlurStart,
        toggleSlur,
        setCursor,
        setLastPitch,
        setAccidental,
        setRhythmSource,
        selectedScoreIndex,
        playbackActions,
      ],
    );

    // Initialize WASM, font, and glyph atlas on mount
    useEffect(
      () =>
        initWasmAndFont({
          atlasFontSize: ATLAS_FONT_SIZE,
          backendRef,
          glyphAtlasRef,
          emitLayoutDebug: useLayoutDebugStore.getState().enabled || usePaginationDebugStore.getState().enabled,
          keepLayoutBackendAlive,
          setWasmReady,
          onError: (error) => {
            setError(error instanceof Error ? error.message : String(error));
            setLoading(false);
          },
        }),
      [keepLayoutBackendAlive],
    );

    useEffect(() => {
      if (!mnxJson || !loading || printPreview) return;
      const task = beginBackgroundTask("Preparing score", true);
      return () => endBackgroundTask(task);
    }, [mnxJson, loading, printPreview]);

    // Track container width for responsive resize (debounced)
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      setContainerWidth(Math.round(el.clientWidth));
      const observer = new ResizeObserver((entries) => {
        clearTimeout(resizeTimerRef.current);
        resizeTimerRef.current = setTimeout(() => {
          for (const entry of entries) {
            setContainerWidth(Math.round(entry.contentRect.width));
          }
        }, 150);
      });
      observer.observe(el);
      return () => {
        observer.disconnect();
        clearTimeout(resizeTimerRef.current);
      };
    }, [containerRef]);

    // Helper: compute display list for given MNX JSON and score index
    const computeDisplayList = useCallback(
      (mnxJson: string, info: ScoreInfo, scoreIdx: number, patchInfo?: PatchInfo, scoreOverride?: Score | null) =>
        computeDisplayListImpl({
          mnxJson,
          info,
          scoreIdx,
          patchInfo,
          partIndex,
          sourcePartIndex,
          useWrittenOverride,
          viewMode,
          selectedPartIds,
          expandedCondensingStaves,
          score: scoreOverride ?? docScoreRef.current,
          engine: backendRef.current,
          perfTracker: perfTrackerRef.current,
          setLayoutPerfDebug,
          pageSetupRef,
          pageSetupOverride,
          showHiddenItems: showHiddenItems && !printPreview,
        }),
      [
        partIndex,
        sourcePartIndex,
        useWrittenOverride,
        viewMode,
        selectedPartIds,
        expandedCondensingStaves,
        docScoreRef,
        showHiddenItems,
        printPreview,
        pageSetupOverride,
      ],
    );

    // Cached ScoreInfo to avoid re-calling WASM getScoreInfo on every edit
    const cachedScoreInfoRef = useRef<ScoreInfo | null>(null);
    const initialLoadRef = useRef<((json: string) => Promise<void>) | null>(null);
    const startInitialLoadRef = useRef<(mnxJson: string, backend: LayoutBackend) => Promise<void>>(() =>
      Promise.resolve(),
    );
    // Track previous mnxJson to detect initial load vs incremental edit
    const prevMnxJsonRef = useRef<string>("");
    // Track the last mnxJson that was fast-painted to avoid duplicate work in useEffect
    const lastFastPaintedJsonRef = useRef<string>("");
    // JSON whose (async) fast layout is currently in flight. Set synchronously
    // by the fast-layout callback so the mnxJson useEffect doesn't redundantly
    // lay out — and re-apply the patch for — an edit the worker is still
    // processing.
    const pendingFastJsonRef = useRef<string>("");
    const lastScoreDefinitionRelayoutKeyRef = useRef<string>("");
    // mnxJson identity at the time of the last view-switch relayout. Lets the
    // view-switch effect detect that the engine layout is already current
    // (so switching among paged modes can skip the WASM relayout) even when no
    // edit has flowed through the fast-paint path that owns lastFastPaintedJsonRef.
    const lastViewRelayoutJsonRef = useRef<string>("");
    const lastContainerWidthRelayoutRef = useRef<number | null>(null);
    const lastDebugRelayoutKeyRef = useRef<string>("");
    // mnxJson whose FULL initial load has already run. The main effect re-fires
    // on view/score/width changes (with dirty===false, isInitialLoad is always
    // true), but only an actual *content* change warrants another full load —
    // view/score changes are owned by the view-switch effect. Without this,
    // every switch re-ran a multi-second WASM pass that committed score index 0
    // (the full score), flashing it over the selected part-score.
    const lastInitialLoadJsonRef = useRef<string>("");
    // mnxJson whose patch chain has already been pre-warmed (one throwaway
    // empty-patch re-seed after the initial load, so the first *user* edit
    // skips the one-time ~1s order re-seed). Guards against double-firing.
    const prewarmedJsonRef = useRef<string>("");
    // Last debug-enabled value actually applied. The debug-toggle effect depends
    // on viewMode/selectedScoreIndex (so a flip uses the current view), but those
    // changing must NOT trigger a relayout there — only an actual flag flip does.
    // Seeded with the flag the backend is created with (see initWasmAndFont), so
    // the initial load is not mistaken for a flip that invalidates the engine
    // cache, repeats the full layout, and skips the patch-chain pre-warm.
    const lastDebugEnabledRef = useRef<boolean>(
      useLayoutDebugStore.getState().enabled || usePaginationDebugStore.getState().enabled,
    );
    // The active secondary relayout owns commit eligibility. A newer view or
    // debug relayout aborts this controller so stale results cannot publish.
    const pendingRelayoutControllerRef = useRef<AbortController | null>(null);

    const handleDisplayListCommit = useCallback(() => {
      setDisplayListVersion((version) => version + 1);
      setLoading(false);
    }, []);
    // Register synchronous fast-layout callback on the global perf tracker.
    // DocumentContext calls this from updateScore BEFORE React state updates,
    // eliminating the ~32ms react-schedule gap.
    useFastLayoutCallback({
      wasmReady,
      computeDisplayList,
      selectedScoreIndex,
      perfTrackerRef,
      cachedScoreInfoRef,
      displayListRef,
      displayListVersionRef,
      spatialIndexRef,
      docScoreRef,
      paintNowRef,
      onDisplayListCommit: handleDisplayListCommit,
      lastFastPaintedJsonRef,
      pendingFastJsonRef,
      lastInitialLoadJsonRef,
      initialLoadRef,
    });

    // Ref to track selectedScoreIndex without triggering the main effect
    const selectedScoreIndexRef = useRef(selectedScoreIndex);
    selectedScoreIndexRef.current = selectedScoreIndex;
    const spacingDebugEnabled = useLayoutDebugStore((s) => s.enabled);
    const paginationDebugEnabled = usePaginationDebugStore((s) => s.enabled);
    const paginationCategories = usePaginationDebugStore((s) => s.categories);
    const inspectedSystem = usePaginationDebugStore((s) => s.selectedSystem);
    const debugEnabled = spacingDebugEnabled || paginationDebugEnabled;

    useEffect(() => {
      if (printPreview) return;
      usePaginationDebugStore
        .getState()
        .setDiagnostics(paginationDebugEnabled ? (displayListRef.current?.layoutDebug?.pagination ?? null) : null);
    }, [displayListVersion, paginationDebugEnabled, printPreview, documentGeneration]);

    useEffect(() => {
      const frame = requestAnimationFrame(() => paintNowRef.current());
      return () => cancelAnimationFrame(frame);
    }, [spacingDebugEnabled, paginationDebugEnabled, paginationCategories, inspectedSystem]);

    // Full layout for new document content. The mnxJson effect starts it, and
    // the layout coalescer starts it for a newly loaded document (`force`
    // re-lays out even identical content) so edits typed during a slow load
    // still queue behind it. Resolves once the layout has committed.
    const startInitialLoad = (mnxJson: string, backend: LayoutBackend, force = false): Promise<void> => {
      // Dedup: a full load is only warranted when the document CONTENT changes.
      // The mnxJson effect also re-fires on view/score/width changes (dirty stays false
      // so isInitialLoad is always true), but those are owned by the view-switch
      // effect operating on the engine's retained score. Re-running a full load
      // here both wastes a multi-second WASM pass and commits the WRONG layout
      // (runInitialLoad lays out the score index passed below), flashing it over
      // the selected part-score.
      if (!force && mnxJson === lastInitialLoadJsonRef.current) {
        return Promise.resolve();
      }
      lastInitialLoadJsonRef.current = mnxJson;

      setLoading(true);
      setError(null);

      return runBackgroundTask(
        "Laying out score",
        () =>
          runInitialLoad({
            mnxJson,
            isStale: () => documentStore.getState().mnxJson !== mnxJson,
            // The parsed document model already holds the routing metadata;
            // asking the worker would parse the whole document a second time.
            getScoreInfo: (j) =>
              docScoreRef.current ? Promise.resolve(scoreInfoFromScore(docScoreRef.current)) : backend.getScoreInfo(j),
            computeDisplayList,
            viewMode,
            containerWidth,
            debugEnabled,
            selectedScoreIndex: selectedScoreIndexRef.current,
            selectedPartIds,
            expandedCondensingStaves,
            pageSetupOverride,
            sourcePartIndex,
            useWrittenOverride,
            cachedScoreInfoRef,
            displayListRef,
            spatialIndexRef,
            docScoreRef,
            perfTracker: perfTrackerRef.current,
            lastScoreDefinitionRelayoutKeyRef,
            lastViewRelayoutJsonRef,
            lastContainerWidthRelayoutRef,
            lastDebugRelayoutKeyRef,
            setScoreInfo,
            setScoreDefinitions,
            setContentSize,
            clearSelection,
            onLayoutCommitted: (key) => {
              completedLayoutKeyRef.current = key;
            },
          }).then(async () => {
            if (documentStore.getState().mnxJson !== mnxJson) return;
            setLoading(false);
            // Publish the layout before retiring its blocking task.
            displayListVersionRef.current += 1;
            setDisplayListVersion(displayListVersionRef.current);
            await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
            if (documentStore.getState().mnxJson === mnxJson) paintNowRef.current(true);
          }),
        !printPreview,
      )
        .then(() => {
          if (documentStore.getState().mnxJson !== mnxJson) return;
          // Pre-warm the patch chain off the critical path: fire one throwaway
          // empty-patch re-seed so the user's first edit isn't the one paying
          // the ~1s order re-seed. Deferred to idle so it never delays the
          // initial paint, and skipped if a real edit already engaged the
          // chain (the edit does the re-seed itself) or the view changed.
          if (prewarmedJsonRef.current !== mnxJson) {
            prewarmedJsonRef.current = mnxJson;
            const schedule =
              typeof requestIdleCallback === "function"
                ? (cb: () => void) => requestIdleCallback(() => cb(), { timeout: 1000 })
                : (cb: () => void) => setTimeout(cb, 0);
            schedule(() => {
              if (documentStore.getState().mnxJson !== mnxJson) return;
              // Bail if an edit already flowed through the fast path (it
              // re-seeded already) or one is in flight (it will).
              if (lastFastPaintedJsonRef.current === mnxJson) return;
              if (pendingFastJsonRef.current) return;
              void prewarmPatchChain({
                scoreIdx: selectedScoreIndexRef.current,
                viewMode,
                selectedPartIds: selectedPartIdsRef.current,
                expandedCondensingStaves: expandedCondensingStavesRef.current,
                score: docScoreRef.current,
                engine: backendRef.current,
                pageSetupRef,
              }).catch(() => {
                // Pre-warm is best-effort; a failure just means the first edit
                // pays the re-seed as before. Allow a retry on next load.
                if (prewarmedJsonRef.current === mnxJson) prewarmedJsonRef.current = "";
              });
            });
          }
        })
        .catch((err: unknown) => {
          if (documentStore.getState().mnxJson !== mnxJson) {
            console.debug("[Layout] Discarding a superseded initial-load error", err);
            return;
          }
          // Allow a retry of this content on the next render.
          if (lastInitialLoadJsonRef.current === mnxJson) lastInitialLoadJsonRef.current = "";
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        });
    };
    startInitialLoadRef.current = startInitialLoad;
    initialLoadRef.current = (json) => {
      const backend = backendRef.current;
      return backend ? startInitialLoad(json, backend, true) : Promise.resolve();
    };

    // Compute display list when MNX JSON changes (from document context)
    useEffect(() => {
      if (!wasmReady || !mnxJson) return;
      const backend = backendRef.current;
      if (!backend) return;

      const isInitialLoad = !prevMnxJsonRef.current || !dirty;
      prevMnxJsonRef.current = mnxJson;

      // Skip if the fast-layout callback already painted this mnxJson — or is
      // still laying it out off-thread (pendingFastJsonRef). Without the
      // pending guard, this effect would re-run the same incremental patch
      // before the worker resolved, applying the edit twice.
      if (mnxJson === lastFastPaintedJsonRef.current || mnxJson === pendingFastJsonRef.current) {
        return;
      }

      // The layout coalescer (registered as `fastLayoutCallback`) owns ALL
      // content edits. During a fast-typed burst it *holds* the latest edit in
      // its pending buffer to collapse the burst onto the single worker — and a
      // held edit is NOT reflected in `pendingFastJsonRef` (the coalescer only
      // sets that when it *fires*, not when it accumulates). So the json-match
      // guard above leaks every held edit through to the fallback below, which
      // would dispatch an *uncoalesced, full* relayout per held edit — turning a
      // 6-keystroke burst into 6 serial multi-second full layouts (the "faster I
      // type, the slower it gets" meltdown). When the callback is registered,
      // defer to it: it guarantees the latest edit is eventually laid out
      // (trailing-edge drain), so nothing is dropped.
      if (!isInitialLoad && perfTrackerRef.current.fastLayoutCallback) {
        return;
      }
      // A view change must not reload the published before-image while the
      // coalescer is still applying the newer working document.
      if (documentStore.getState().workingScore !== documentStore.getState().score) {
        return;
      }

      // ── Fast path for incremental edits (fallback if callback wasn't registered) ──
      if (!isInitialLoad && cachedScoreInfoRef.current) {
        markPerformance("viritura:fast-effect-start");
        try {
          measurePerformance("viritura:react-schedule", "viritura:setState-done", "viritura:fast-effect-start");
        } catch {
          /* ignore */
        }
        pendingFastJsonRef.current = mnxJson;
        const requestedScore = docScoreRef.current;
        void runFastLayoutAndPaint({
          json: mnxJson,
          computeDisplayList: (j) => computeDisplayList(j, cachedScoreInfoRef.current!, selectedScoreIndexRef.current),
          displayListRef,
          displayListVersionRef,
          spatialIndexRef,
          docScoreRef,
          paintNowRef,
          perfTracker: perfTrackerRef.current,
          onDisplayListCommit: handleDisplayListCommit,
          shouldCommit: () => documentStore.getState().mnxJson === mnxJson && docScoreRef.current === requestedScore,
        })
          .then(() => {
            lastFastPaintedJsonRef.current = mnxJson;
          })
          .catch((err: unknown) => {
            setError(err instanceof Error ? err.message : String(err));
          })
          .finally(() => {
            if (pendingFastJsonRef.current === mnxJson) pendingFastJsonRef.current = "";
          });
        return;
      }

      void startInitialLoadRef.current(mnxJson, backend);
    }, [
      mnxJson,
      documentStore,
      partIndex,
      sourcePartIndex,
      useWrittenOverride,
      selectedPartIds,
      expandedCondensingStaves,
      pageSetupOverride,
      wasmReady,
      computeDisplayList,
      clearSelection,
      dirty,
      viewMode,
      containerWidth,
      debugEnabled,
      docScoreRef,
      handleDisplayListCommit,
      printPreview,
    ]);

    useScoreViewRelayout({
      selectedScoreIndex,
      scoreDefinitions,
      wasmReady,
      mnxJson,
      viewMode,
      selectedPartIds,
      expandedCondensingStaves,
      computeDisplayList,
      backendRef,
      docScoreRef,
      publishedScore: docScore,
      pageSetupRef,
      pageSetupOverride,
      sourcePartIndex,
      useWrittenOverride,
      cachedScoreInfoRef,
      displayListRef,
      displayListVersion,
      displayListVersionRef,
      spatialIndexRef,
      paintNowRef,
      lastRelayoutKeyRef: lastScoreDefinitionRelayoutKeyRef,
      lastRelayoutJsonRef: lastViewRelayoutJsonRef,
      pendingRelayoutControllerRef,
      setContentSize,
      setDisplayListVersion,
      blocking: !printPreview,
      onLayoutError: setError,
      onLayoutCommitted: (key) => {
        setError(null);
        setLoading(false);
        completedLayoutKeyRef.current = key;
      },
    });

    // React to container-width changes (responsive resize). The engine layout
    // is INDEPENDENT of container width — the page width handed to the engine
    // comes from the score's page setup (or 0 in horizon mode), never from the
    // container (see resolvePageSetup). Container width only feeds the
    // fit-to-width *zoom* (parentEffects) and paint-time page placement, both
    // handled by the repaint path. So a width change must NOT trigger a full
    // WASM relayout: doing so re-parsed the (potentially huge) MNX and produced
    // an identical display list, and on engrave-mode entry the mount-time width
    // changes (0 → measured → panel animation) stacked several multi-second
    // relayouts that OOM-crashed the page. Recompute only the scroll content
    // size from the existing display list.
    useEffect(() => {
      if (!wasmReady || !mnxJson || containerWidth === 0) return;
      if (lastContainerWidthRelayoutRef.current === containerWidth) return;
      lastContainerWidthRelayoutRef.current = containerWidth;
      const dl = displayListRef.current;
      if (dl) setContentSize(contentSizeForMode(dl, viewMode));
    }, [containerWidth, wasmReady, mnxJson, viewMode]);

    // Re-layout when the spacing-debug "enabled" flag flips so the next
    // DisplayList carries (or drops) the layoutDebug sidecar. Without this,
    // toggling the panel wouldn't show the overlay until the next edit.
    useEffect(() => {
      if (!wasmReady || !mnxJson || scoreDefinitions.length === 0) return;
      // Only act on an ACTUAL debug-flag flip. This effect depends on
      // viewMode/selectedScoreIndex/computeDisplayList (so a flip re-lays-out the
      // current view), but those changing must NOT relayout here — the
      // view-switch effect owns view/score changes and the backend retains the
      // emit-debug flag, so its relayout already carries the sidecar. Without
      // this guard the effect committed an UNGUARDED display list on every view
      // and score switch, racing the view-switch relayout (it was a hidden third
      // committer behind the part-switch flicker).
      if (lastDebugEnabledRef.current === debugEnabled) return;
      lastDebugEnabledRef.current = debugEnabled;
      const backend = backendRef.current;
      if (!backend) return;
      // Propagate the debug flag to the (possibly worker-hosted) engine so the
      // next layout emits/drops the layoutDebug sidecar, then bust the cache so
      // the engine re-runs (its measure cache is independent of the flag).
      backend.setEmitLayoutDebug(debugEnabled);
      backend.invalidateCache();
      pendingRelayoutControllerRef.current?.abort();
      const controller = new AbortController();
      pendingRelayoutControllerRef.current = controller;
      void runSecondaryRelayout({
        mnxJson,
        selectedScoreIndex,
        viewMode,
        computeDisplayList,
        getScoreInfo: (j) => backend.getScoreInfo(j),
        cachedScoreInfoRef,
        displayListRef,
        displayListVersionRef,
        spatialIndexRef,
        docScoreRef,
        paintNowRef,
        setDisplayListVersion, // no setContentSize for debug path
        forceDirectPaint: true,
        isStale: () => controller.signal.aborted,
      })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) {
            console.error("[LayoutDebug] Could not update diagnostics:", error);
          }
        })
        .finally(() => {
          if (pendingRelayoutControllerRef.current === controller) {
            pendingRelayoutControllerRef.current = null;
          }
        });
    }, [
      debugEnabled,
      wasmReady,
      mnxJson,
      computeDisplayList,
      selectedScoreIndex,
      scoreDefinitions.length,
      viewMode,
      docScoreRef,
    ]);

    // Build set of selected element IDs for the overlay
    const derivedSelectedIds = useMemo(() => {
      const index = displayListVersion > 0 ? spatialIndexRef.current : null;
      return computeSelectedIds(selection, index, docScore);
    }, [selection, displayListVersion, docScore]);
    const selectedIds = useStableIdSet(derivedSelectedIds);
    const selectionStatus = useMemo(() => selectionAnnouncement(selection), [selection]);

    // ─── Spanner handle drag state ─────────────────
    const spannerDragRef = useRef<import("./paintScoreFrame").SpannerDragState | null>(null);

    // ─── Slur bezier-handle drag state (engrave mode) ─────────────
    /**
     * Per-handle (p0/p1/p2/p3) drag of a slur's bezier spine. While a drag is
     * active, the base painter suppresses the original tagged command and
     * paintEngraveAdornments asks Rust to cut a filled preview from the live
     * handle delta. On drop, the pixel delta is converted to spatia using `sp`
     * and composed with any existing override so user edits accumulate.
     */
    const slurHandleDragRef = useRef<import("./paintScoreFrame").SlurHandleDragState | null>(null);
    /** `${elementId}::p0|p1|p2|p3` of the slur handle currently under the cursor (engrave mode hover). */
    const hoverSlurHandleKeyRef = useRef<string | null>(null);
    /**
     * Live text-expression drag state (engrave mode). While a drag is active,
     * paintEngraveAdornments reads `dxPx`/`dyPx` to draw a translucent ghost of
     * the element's bbox translated by the in-progress drag, so the move
     * previews before it commits (mirrors the slur handle drag preview).
     */
    const textExpressionDragRef = useRef<import("./paintScoreFrame").TextExpressionDragState | null>(null);
    /**
     * Element id of the currently selected slur in engrave mode. Only when set
     * do bezier handles become visible / interactive. Cleared by clicking empty
     * canvas or another slur. The state mirror exists so the context menu and
     * other React-driven UI can react to changes.
     */
    const selectedSlurIdRef = useRef<string | null>(null);
    const [, setSelectedSlurIdState] = useState<string | null>(null);
    const setSelectedSlurId = useCallback((id: string | null) => {
      if (selectedSlurIdRef.current === id) return;
      selectedSlurIdRef.current = id;
      setSelectedSlurIdState(id);
      onEngraveSlurSelectionChangeRef.current?.(id);
      repaintRef.current?.();
    }, []);
    useEffect(() => {
      if (interactionMode !== "write") return;
      const writeSlurId =
        selection.kind === "single" && selection.elementId.startsWith("slur/") ? selection.elementId : null;
      setSelectedSlurId(writeSlurId);
    }, [interactionMode, selection, setSelectedSlurId]);
    const commitSlurReanchor = useCallback(
      (slurElementId: string, end: "start" | "end", newEventId: string) => {
        const score = docScoreRef.current;
        if (!score) return;
        const nextElementId = reanchoredSlurElementId(score, slurElementId, end, newEventId);
        if (!nextElementId || nextElementId === slurElementId) return;
        const nextScore = reanchorSlurInScore(score, slurElementId, end, newEventId);
        if (nextScore === score) return;

        const externalCommit = onEngraveSlurReanchorRef.current;
        if (externalCommit) externalCommit(slurElementId, end, newEventId);
        else updateScore(nextScore);

        setSelectedSlurId(nextElementId);
        if (interactionModeRef.current === "write") selectElement(nextElementId);
      },
      [docScoreRef, selectElement, setSelectedSlurId, updateScore],
    );
    /** Right-click menu, anchored at the click position: editing commands in write mode, slur shape in engrave. */
    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

    /**
     * Build snap points for the spanner drag ruler — body lives in
     * dragSnapPoints.ts.
     */
    const buildDragSnapPoints = useCallback(
      (partIndex: number, fine: boolean) =>
        buildDragSnapPointsImpl(
          docScoreRef.current,
          spatialIndexRef.current,
          displayListRef.current?.measureBounds,
          partIndex,
          fine,
        ),
      [docScoreRef],
    );
    // Repaint on viewport or content changes
    /** Track previous zoom to detect active zooming and bypass tiles. */
    const prevZoomRef = useRef(viewport.zoom);
    const performanceOverlayEnabled = useDebugSettingsStore((s) => s.performanceOverlay);
    const hitboxOverlayEnabled = useDebugSettingsStore((s) => s.hitboxOverlay);
    const tileCacheDisabled = useDebugSettingsStore((s) => s.tileCacheDisabled);

    /**
     * Core paint logic — can be called synchronously or from rAF.
     * Body lives in `paintScoreFrame.ts`; this wrapper just gathers refs/state.
     * @param forceDirect If true, bypass tile cache for a fast single-frame render.
     */
    const remoteCursors = useRemoteCollaboratorCursors();

    useEffect(() => {
      if (printPreview) return;
      return registerJumpToMeasure((measureIndex) => {
        scrollToMeasure(measureIndex, displayListRef, containerRef, viewport, viewMode, (x, y) => {
          pendingViewportRef.current = null;
          setScroll(x, y);
        });
      });
    }, [printPreview, viewport, viewMode, containerRef, setScroll]);

    useViewportMeasureReport({
      enabled: !printPreview,
      displayListRef,
      displayListVersion,
      contentSize,
      containerRef,
      viewport,
      viewMode,
    });

    const paintNow = useCallback(
      (forceDirect = false) => {
        markPerformance("viritura:paint-callback-entry");
        try {
          measurePerformance(
            "viritura:paint-callback-dispatch",
            "viritura:raf-callback",
            "viritura:paint-callback-entry",
          );
        } catch {
          /* optional performance telemetry */
        }
        const canvas = canvasRef.current;
        const dl = displayListRef.current;
        if (!canvas || !dl) return;
        const firstSelectedId = selectedIds?.values().next().value;
        markPerformance("viritura:paint-callback-ready");
        paintScoreFrame({
          canvas,
          container: containerRef.current,
          score: docScoreRef.current,
          displayList: dl,
          forceDirect,
          viewport,
          prevZoomRef,
          selectedIds,
          selectionVoiceIndex: selectionVoiceIndex(docScoreRef.current, firstSelectedId),
          selection,
          viewMode,
          printPreview,
          bare: interactionModeRef.current === "click",
          safeAreaLeft: safeArea?.left ?? 0,
          hitboxOverlayEnabled,
          performanceOverlayEnabled,
          interactionMode: interactionModeRef.current === "engrave" ? "engrave" : "write",
          perfTracker: perfTrackerRef.current,
          tileCache: tileCacheRef.current,
          glyphAtlas: glyphAtlasRef.current,
          spatialIndex: spatialIndexRef.current,
          displayListVersion: displayListVersionRef.current,
          pageSetup: pageSetupRef.current,
          engraveBarlineHover: engraveBarlineHoverRef.current,
          engraveAdornments: engraveAdornmentsRef.current,
          selectedEngraveMarkerId: selectedEngraveMarkerIdRef.current,
          partIdByIndex: partIdByIndexRef.current,
          engraveEyeHoverId: engraveEyeHoverIdRef.current,
          engraveGhostRailHoverId: engraveGhostRailHoverIdRef.current,
          engraveHoverFadeT: engraveHoverFadeTRef.current,
          slurHandleDrag: slurHandleDragRef.current,
          hoverSlurHandleKey: hoverSlurHandleKeyRef.current,
          selectedSlurId: selectedSlurIdRef.current,
          textExpressionDrag: textExpressionDragRef.current,
          spannerDrag: spannerDragRef.current,
          remoteCursors,
          scorelintMarkers,
          selectedScoreIndex,
          stickyClefCache: stickyClefCacheRef.current,
        });
      },
      [
        viewport,
        containerRef,
        selectedIds,
        viewMode,
        selection,
        hitboxOverlayEnabled,
        performanceOverlayEnabled,
        printPreview,
        docScoreRef,
        partIdByIndexRef,
        safeArea?.left,
        remoteCursors,
        scorelintMarkers,
        selectedScoreIndex,
      ],
    );

    paintNowRef.current = paintNow;

    const clickFollowPaintRef = useRef(false);
    const setClickFollowScroll = useCallback(
      (x: number, y: number) => {
        clickFollowPaintRef.current = true;
        setScroll(x, y);
      },
      [setScroll],
    );
    useLayoutEffect(() => {
      if (!clickFollowPaintRef.current) return;
      clickFollowPaintRef.current = false;
      // Paint the followed frame before removing its reader-turn preview.
      if (!loading && displayListRef.current) paintNow();
    }, [loading, paintNow]);

    const { repaint, cancelRepaint } = useCanvasRepaint(paintNow, paintNowRef, tileCacheRef);
    repaintRef.current = repaint;

    useEffect(() => {
      if (!loading && displayListRef.current) {
        repaint();
      }
      return cancelRepaint;
    }, [loading, repaint, selectedIds, cancelRepaint, scorelintMarkers]);

    // Repaint when theme changes so workspace background and tile cache refresh
    const theme = useThemeStore((s) => s.theme);
    useEffect(() => {
      if (!loading && displayListRef.current) {
        repaintRef.current?.();
      }
    }, [theme, loading]);

    useEffect(() => {
      if (!loading && displayListRef.current) {
        repaintRef.current?.();
      }
    }, [performanceOverlayEnabled, hitboxOverlayEnabled, tileCacheDisabled, loading]);

    // Repaint when perf overlay is toggled from settings or the console helper.
    useEffect(() => {
      const handler = () => repaint();
      window.addEventListener("viritura:perf-toggle", handler);
      return () => window.removeEventListener("viritura:perf-toggle", handler);
    }, [repaint]);

    // Repaint when the paper-background pattern finishes loading. First paint
    // falls back to a cream solid fill; once the noise tile is rasterized we
    // re-render so the paper texture comes in.
    useEffect(() => {
      const handler = () => repaintRef.current?.();
      window.addEventListener("viritura:paper-ready", handler);
      return () => window.removeEventListener("viritura:paper-ready", handler);
    }, []);

    // Repaint when engrave-mode adornments change (markers list, mode toggle, selection)
    useEffect(() => {
      if (!loading && displayListRef.current) repaintRef.current?.();
    }, [interactionMode, engraveAdornments, selectedEngraveMarkerId, loading]);

    // Track whether a drag occurred between mousedown and mouseup
    const dragOccurredRef = useRef(false);
    const mouseDownPosRef = useRef<{ x: number; y: number } | null>(null);
    const panPointerIdRef = useRef<number | null>(null);

    // ─── Commit spanner drag (body in commitSpannerDrag.ts) ──────────
    const commitSpannerDrag = useCallback(
      (hit: SpannerHandleHit, dragX: number) => {
        const score = docScoreRef.current;
        if (!score) return;
        const drag = spannerDragRef.current;
        const endingPlan = planEndingDrag(score, hit, dragX, drag?.snapPoints ?? [], drag?.dragY);
        if (endingPlan.kind === "error") {
          toast.warning(endingPlan.error);
          return;
        }
        const newScore = commitSpannerDragImpl(score, hit, dragX, drag?.snapPoints ?? [], drag?.dragY);
        if (newScore !== score) {
          updateScore(newScore);
          const trillTarget = resolveTrillLineDragTarget(hit, dragX, drag?.snapPoints ?? [], drag?.dragY);
          if (trillTarget) selectElement(trillTarget.elementId);
          if (endingPlan.kind === "move") selectElement(endingPlan.elementId);
        }
      },
      [docScoreRef, selectElement, updateScore],
    );
    // ─── Canvas pointer handlers (bodies live in canvasHandlers.ts) ───
    const canvasHandlerCtx: CanvasHandlerCtx = useMemo(
      () => ({
        viewport,
        viewMode,
        selectedScoreIndex,
        selectedIds,
        performanceOverlayEnabled,
        canvasRef,
        spatialIndexRef,
        displayListRef,
        displayListVersionRef,
        perfTrackerRef,
        dragOccurredRef,
        mouseDownPosRef,
        panPointerIdRef,
        dragLockRef,
        spannerDragRef,
        slurHandleDragRef,
        textExpressionDragRef,
        interactionModeRef,
        onClickMeasureRef,
        pageSetupRef,
        engraveAdornmentsRef,
        partIdByIndexRef,
        selectedSlurIdRef,
        engraveBarlineHoverRef,
        engraveEyeHoverIdRef,
        engraveGhostRailHoverIdRef,
        hoverSlurHandleKeyRef,
        repaintRef,
        onEngraveStaffEyeClickRef,
        onOpenGhostRailPopoverRef,
        onEngraveMarkerClickRef,
        onEngraveBarlineClickRef,
        onEngraveBarlineHoverRef,
        onEngraveEmptyClickRef,
        onEngraveSlurShapeEditRef,
        onEngraveSlurShapeResetRef,
        buildSelectionMenuItemsRef,
        onEngraveTextExpressionOffsetEditRef,
        docScoreRef,
        repaint,
        previewChord: playbackActions.previewChord,
        commitSlurReanchor,
        setSelectedSlurId,
        selectElement,
        selectElements,
        extendSelection,
        toggleSelection,
        clearSelection,
        onStaffSelect,
        selectMeasure,
        extendMeasure,
        toggleNoteInput,
        commitSpannerDrag,
        buildDragSnapPoints,
        startEngraveHoverFade,
        setEngraveHoverCursor,
        setContextMenu,
      }),
      [
        viewport,
        viewMode,
        selectedScoreIndex,
        selectedIds,
        performanceOverlayEnabled,
        docScoreRef,
        partIdByIndexRef,
        canvasRef,
        dragLockRef,
        repaint,
        playbackActions.previewChord,
        commitSlurReanchor,
        setSelectedSlurId,
        selectElement,
        selectElements,
        extendSelection,
        toggleSelection,
        clearSelection,
        onStaffSelect,
        selectMeasure,
        extendMeasure,
        toggleNoteInput,
        commitSpannerDrag,
        buildDragSnapPoints,
        startEngraveHoverFade,
      ],
    );

    const handleCanvasClick = useCallback(
      (e: React.MouseEvent<HTMLCanvasElement>) => handleCanvasClickImpl(e, canvasHandlerCtx),
      [canvasHandlerCtx],
    );
    const handleCanvasMouseDown = useCallback(
      (e: React.PointerEvent<HTMLCanvasElement>) => handleCanvasMouseDownImpl(e, canvasHandlerCtx),
      [canvasHandlerCtx],
    );
    const handleCanvasMouseUp = useCallback(
      (e: React.PointerEvent<HTMLCanvasElement>) => handleCanvasMouseUpImpl(e, canvasHandlerCtx),
      [canvasHandlerCtx],
    );
    const handleCanvasMouseMove = useCallback(
      (e: React.PointerEvent<HTMLCanvasElement>) => handleCanvasMouseMoveImpl(e, canvasHandlerCtx),
      [canvasHandlerCtx],
    );
    const handleCanvasMouseLeave = useCallback(() => handleCanvasMouseLeaveImpl(canvasHandlerCtx), [canvasHandlerCtx]);
    const handleCanvasPointerCancel = useCallback(
      (e: React.PointerEvent<HTMLCanvasElement>) => handleCanvasPointerCancelImpl(e, canvasHandlerCtx),
      [canvasHandlerCtx],
    );
    const handleCanvasContextMenu = useCallback(
      (e: React.MouseEvent<HTMLCanvasElement>) => handleCanvasContextMenuImpl(e, canvasHandlerCtx),
      [canvasHandlerCtx],
    );
    // Close any open ghost-rail popover when leaving engrave mode (the overlay
    // only renders in engrave, so a stale descriptor would otherwise reappear
    // on return).
    useEffect(() => {
      if (interactionMode !== "engrave") setOpenGhostRail(null);
    }, [interactionMode]);

    const handleGhostRailToggle = useCallback((systemMeasureId: string, partId: string, nextVisible: boolean) => {
      onEngraveStaffEyeClickRef.current?.({
        id: `ghost:${systemMeasureId}|${partId}`,
        systemMeasureId,
        partId,
        // `visible` is the *current* state on the StaffEyeHit contract.
        // The EngraveView handler will flip it, so pass the opposite of
        // what we want.
        visible: !nextVisible,
      });
    }, []);

    const rootStyle = interactionMode === "click" ? { ...SCORE_ROOT_STYLE, background: "#fff" } : SCORE_ROOT_STYLE;
    const canvasBusy = !printPreview && Boolean(loadingTask || loading);
    const showLoading = canvasBusy && !error;
    const loadingPadding = {
      paddingLeft: safeArea?.left ?? 0,
      paddingRight: safeArea?.right ?? 0,
      paddingTop: safeArea?.top ?? 0,
      paddingBottom: safeArea?.bottom ?? 0,
    };
    return (
      <div ref={containerRef} style={rootStyle}>
        {showLoading && (
          <ScoreLoading
            label={loadingTask?.label ?? (!wasmReady ? "Loading notation engine" : "Loading score")}
            style={loadingPadding}
          />
        )}
        {error && <div style={SCORE_ERROR_STYLE}>Error loading score: {error}</div>}
        <div
          style={showLoading ? { ...SCORE_CANVAS_WRAP_STYLE, visibility: "hidden" } : SCORE_CANVAS_WRAP_STYLE}
          inert={canvasBusy}
        >
          <canvas
            ref={canvasRef}
            tabIndex={0}
            role="application"
            aria-label="Interactive music score"
            aria-describedby={selectionStatusId}
            onClick={printPreview ? undefined : handleCanvasClick}
            onPointerDown={printPreview ? undefined : handleCanvasMouseDown}
            onPointerUp={printPreview ? undefined : handleCanvasMouseUp}
            onPointerMove={printPreview ? undefined : handleCanvasMouseMove}
            onPointerLeave={printPreview ? undefined : handleCanvasMouseLeave}
            onPointerCancel={printPreview ? undefined : handleCanvasPointerCancel}
            onContextMenu={printPreview ? undefined : handleCanvasContextMenu}
            onAuxClick={(e) => {
              if (e.button === 1) e.preventDefault();
            }}
            style={scoreCanvasElementStyle(
              !(loading || !wasmReady),
              printPreview
                ? "default"
                : isDragging
                  ? "grabbing"
                  : interactionMode === "engrave"
                    ? engraveHoverCursor
                      ? "pointer"
                      : "default"
                    : noteInputState.active
                      ? "crosshair"
                      : "default",
              printPreview,
              theme,
            )}
          >
            Interactive music score
          </canvas>
          {!loading && wasmReady && !error && !printPreview && !chordTrackActive && (
            <UnsupportedChordOverlay
              score={docScore}
              selectedScoreIndex={selectedScoreIndex}
              displayList={displayListRef.current}
              spatialIndex={spatialIndexRef.current}
              displayListVersion={displayListVersion}
              viewport={viewport}
              viewMode={viewMode}
              printPreview={printPreview}
              onSelect={selectElement}
            />
          )}
          {!loading && wasmReady && !error && chordTrackActive && displayListRef.current && (
            <ChordTrack
              key={documentGeneration}
              displayList={displayListRef.current}
              viewport={viewport}
              playhead={playback.status === "playing" ? playback.playheadPosition : null}
              safeAreaLeft={safeArea?.left ?? 0}
              safeAreaTop={safeArea?.top ?? 0}
              safeAreaBottom={safeArea?.bottom ?? 0}
              onPanBy={(deltaX) => setScroll(viewport.scrollX + deltaX / viewport.zoom, viewport.scrollY)}
              onRevealPoint={(point) =>
                setScroll(point.x - ((safeArea?.left ?? 0) + 160) / viewport.zoom, viewport.scrollY)
              }
            />
          )}
          <span id={selectionStatusId} aria-live="polite" style={SCREEN_READER_ONLY_STYLE}>
            {selectionStatus}
          </span>
          {!printPreview && interactionMode !== "click" && onScorelintMarkerSelect && scorelintMarkers?.length ? (
            <ScorelintMarkerLayer
              displayList={displayListRef.current}
              displayListVersion={displayListVersion}
              score={docScore}
              selectedScoreIndex={selectedScoreIndex}
              markers={scorelintMarkers}
              viewMode={viewMode}
              viewport={viewport}
              onSelect={onScorelintMarkerSelect}
              onFix={onScorelintMarkerFix}
            />
          ) : null}
          {!printPreview && interactionMode !== "click" && remoteCursors.length > 0 && (
            <CollaboratorCursorBadges
              displayList={displayListRef.current}
              cursors={remoteCursors}
              scrollX={viewport.scrollX}
              scrollY={viewport.scrollY}
              zoom={viewport.zoom}
              viewMode={viewMode}
            />
          )}
          {!printPreview && interactionMode !== "click" && (
            <InputCursor
              displayList={displayListRef.current}
              displayListRef={displayListRef}
              scrollX={viewport.scrollX}
              scrollY={viewport.scrollY}
              zoom={viewport.zoom}
              viewMode={viewMode}
              onClick={noteInputState.active ? handleNoteInputClick : undefined}
              spatialIndex={spatialIndexRef.current}
              score={docScoreRef.current}
              onHoverBeat={onHoverBeat}
            />
          )}
          {interactionMode !== "click" && (
            <PlayheadOverlay
              playheadPosition={
                playback.status === "playing" && !loading && wasmReady && !error ? playback.playheadPosition : null
              }
              displayList={displayListRef.current}
              scrollX={viewport.scrollX}
              scrollY={viewport.scrollY}
              zoom={viewport.zoom}
              viewMode={viewMode}
              onPlayheadRect={follow.onPlayheadRect}
            />
          )}
          {interactionMode === "click" && (
            <ClickCanvasOverlays
              displayList={displayListRef.current}
              scrollX={viewport.scrollX}
              scrollY={viewport.scrollY}
              zoom={viewport.zoom}
              viewMode={viewMode}
              containerRef={containerRef}
              canvasRef={canvasRef}
              setScroll={setClickFollowScroll}
              safeArea={safeArea}
            />
          )}
          {interactionMode !== "click" && (
            <FollowPlayheadButton
              visible={playback.status === "playing" && follow.detached}
              onClick={follow.reengage}
            />
          )}
          {!printPreview && onToggleCondensedStaff && (
            <CondensedStaffToggles
              score={docScore}
              displayList={displayListRef.current}
              displayListVersion={displayListVersion}
              selectedScoreIndex={selectedScoreIndex}
              expanded={expandedCondensingStaves ?? EMPTY_EXPANDED}
              onToggle={onToggleCondensedStaff}
              scrollX={viewport.scrollX}
              scrollY={viewport.scrollY}
              zoom={viewport.zoom}
              viewMode={viewMode}
              safeAreaLeft={safeArea?.left ?? 0}
            />
          )}
          {interactionMode === "engrave" && (
            <GhostRailOverlay
              openRail={openGhostRail}
              zoom={viewport.zoom}
              scrollX={viewport.scrollX}
              scrollY={viewport.scrollY}
              ringSize={24}
              onClose={() => setOpenGhostRail(null)}
              onTogglePart={handleGhostRailToggle}
            />
          )}
        </div>
        <ContextMenu state={contextMenu} onClose={() => setContextMenu(null)} />
      </div>
    );
  },
);
