import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import { PanelBottom } from "lucide-react";
import { readerSpreadOffset } from "@viritura/renderer";
import { Button, Select, Slider, WORKSPACE_STATUS_ZONE_HEIGHT } from "@viritura/ui";
import { ToolbarPortal } from "../components/AppShell";
import { WorkspaceToolbar, WorkspaceToolbarGroup } from "../components/WorkspaceToolbar";
import { ScoreSwitcherPicker } from "../scoreSwitcher";
import { ProjectFileSwitcher } from "../projectFiles";
import type { ScoreCanvasHandle } from "../components/ScoreCanvas";
import { ClickControllerHost } from "./ClickControllerHost";
import { ClickScoreControls, type ClickScoreSettings } from "./ClickScoreControls";
import { clickBarAtTime, clickScorePosition, clickStartPosition } from "./barNavigation";
import { useClickPlayer } from "./useClickPlayer";
import { useClickSpaceShortcut } from "./useClickSpaceShortcut";
import { useExclusiveClickAudio } from "./useExclusiveClickAudio";
import { publishClickCanvasConfig, publishClickCanvasPlayback } from "../store/clickCanvasStore";
import { usePublishClickDock } from "../store/clickDockStore";
import { useDocumentStore } from "../store/DocumentContext";
import { ClickScoreInteractions, type ReaderScreen } from "./ClickScoreInteractions";
import { getLifeSizeZoom } from "../zoomScale";
import { readerViewMode, readerScreenTurns, useReaderViewStore } from "../readerView";
import { FullscreenButton } from "../fullscreen";
import { ClickDockedTransport } from "./ClickDockedTransport";
import styles from "./ClickView.module.css";

function scoreInteractionsEnabled(active: boolean, busy: boolean, dialSettling: boolean, responsive: boolean): boolean {
  return (!active || responsive) && !busy && !dialSettling;
}

function statusLabel(
  phase: ReturnType<typeof useClickPlayer>["phase"],
  busy: boolean,
  countingOff: boolean,
  tempoPercent: number,
  document: ReturnType<typeof useClickPlayer>["document"],
): string {
  if (busy) return "Preparing";
  if (countingOff) return "Counting off";
  if (document && tempoPercent === 0) return "Set tempo above 0% to start";
  return { empty: "", ready: "Ready", playing: "Playing", complete: "Finished" }[phase];
}

type ClickPlayer = ReturnType<typeof useClickPlayer>;

/** Where the dials and playhead point: the live click clock while playing, otherwise the chosen start. */
function clickCursor(player: ClickPlayer, active: boolean) {
  const { document, program, elapsed, tempoPercent, startBar } = player;
  if (active && document && program) {
    return {
      countingOff: elapsed < program.countoffSeconds,
      barIndex: clickBarAtTime(document.timing, program, elapsed, tempoPercent),
      scorePosition: clickScorePosition(document.timing, program, elapsed, tempoPercent),
    };
  }
  return {
    countingOff: false,
    barIndex: startBar,
    scorePosition: document ? clickStartPosition(document.timing, startBar) : { measureIndex: 0, beat: 0 },
  };
}

function canStartClick(player: ClickPlayer, dialSettling: boolean): boolean {
  return !player.busy && !dialSettling && player.tempoPercent > 0 && player.document !== undefined;
}

function showFloatingController(docked: boolean, controlsVisible: boolean, active: boolean, busy: boolean): boolean {
  return controlsVisible || (!docked && (active || busy));
}

function clickUseWritten(settings: ClickScoreSettings, document: ClickPlayer["document"]): boolean {
  return settings.useWritten ?? document?.scoreViews[settings.viewIndex]?.useWritten ?? false;
}

interface ClickSettingsBarProps {
  readonly player: ClickPlayer;
  readonly views: NonNullable<ClickPlayer["document"]>["scoreViews"];
  readonly hidden: boolean;
  readonly statusId: string;
  readonly settings: ClickScoreSettings;
  readonly onSettingsChange: (settings: ClickScoreSettings) => void;
  readonly controlsVisible: boolean;
  readonly onToggleControls: () => void;
  readonly docked: boolean;
}

/** Session click and score view controls; hidden during a take so only the transport remains. */
function ClickSettingsBar({
  player,
  views,
  hidden,
  statusId,
  settings,
  onSettingsChange,
  controlsVisible,
  onToggleControls,
  docked,
}: ClickSettingsBarProps) {
  const tempoId = useId();
  const clicksId = useId();
  const entries = useMemo(
    () => views.map((view, index) => ({ index, name: view.label, isScore: view.isScore })),
    [views],
  );
  return (
    <ToolbarPortal>
      <div className={styles.toolbar} role="group" aria-label="Click settings" hidden={hidden}>
        <WorkspaceToolbar
          left={
            <>
              <ProjectFileSwitcher className={styles.filePicker} disabled={hidden || player.busy} />
              <div className={styles.scorePicker}>
                <ScoreSwitcherPicker
                  entries={entries}
                  selectedScoreIndex={settings.viewIndex}
                  onSelectScore={(viewIndex) => {
                    if (viewIndex !== settings.viewIndex) {
                      onSettingsChange({ ...settings, viewIndex, useWritten: undefined });
                    }
                  }}
                  disabled={hidden || player.busy}
                />
              </div>
            </>
          }
          right={
            <WorkspaceToolbarGroup label="Click session settings">
              <FullscreenButton />
              {!docked && (
                <Button
                  size="sm"
                  active={controlsVisible}
                  ariaLabel="Click controls"
                  tooltip="Click controls"
                  className={styles.controlsToggle}
                  onClick={onToggleControls}
                >
                  <PanelBottom size={18} aria-hidden="true" />
                  <span>Click controls</span>
                </Button>
              )}
              <fieldset className={styles.tempo} disabled={hidden || player.busy}>
                <label htmlFor={tempoId}>Session tempo %</label>
                <Slider
                  id={tempoId}
                  min={0}
                  max={100}
                  step={1}
                  value={player.tempoPercent}
                  onChange={player.setTempoPercent}
                  ariaDescribedBy={statusId}
                />
                <output htmlFor={tempoId} aria-label="Session tempo percentage">
                  {player.tempoPercent}%
                </output>
              </fieldset>
              <fieldset className={styles.tempo} disabled={hidden || player.busy}>
                <label htmlFor={clicksId}>Clicks per beat</label>
                <Select
                  id={clicksId}
                  value={String(player.clicksPerBeat ?? "score")}
                  options={[
                    { value: "score", label: "Follow score", triggerLabel: "Score" },
                    { value: "0", label: "No clicks (free time)", triggerLabel: "0" },
                    ...[1, 2, 3, 4, 5].map((value) => ({ value: String(value), label: String(value) })),
                  ]}
                  onValueChange={(value) => player.setClicksPerBeat(value === "score" ? undefined : Number(value))}
                  disabled={hidden || player.busy}
                  fullWidth={false}
                />
              </fieldset>
            </WorkspaceToolbarGroup>
          }
        />
      </div>
    </ToolbarPortal>
  );
}

const DEFAULT_SCORE_SETTINGS: ClickScoreSettings = {
  viewIndex: 0,
  viewMode: "horizon",
  zoom: getLifeSizeZoom(),
  fitMode: "height",
  fitRequest: 0,
};

const CONTROLLER_STYLE: CSSProperties & { "--workspace-status-zone-height": string } = {
  "--workspace-status-zone-height": `${WORKSPACE_STATUS_ZONE_HEIGHT}px`,
};

function applyScoreSettings(
  next: ClickScoreSettings,
  current: ClickScoreSettings,
  canvasRef: RefObject<ScoreCanvasHandle | null>,
  setScoreSettings: (settings: ClickScoreSettings) => void,
): void {
  if (next.zoom !== current.zoom) canvasRef.current?.setZoom(next.zoom);
  setScoreSettings(next);
}

interface ClickViewProps {
  /** Serialized MNX of the open document. */
  readonly mnx: string;
  readonly canvasRef?: RefObject<ScoreCanvasHandle | null>;
  readonly canvasZoom?: number;
  readonly docked?: boolean;
}

/** Click activity: a click-only recording transport for the open document. */
export function ClickView({ mnx, canvasRef, canvasZoom, docked = false }: ClickViewProps) {
  const fallbackCanvasRef = useRef<ScoreCanvasHandle | null>(null);
  const activeCanvasRef = canvasRef ?? fallbackCanvasRef;
  const releaseOtherAudio = useExclusiveClickAudio();
  const documentGeneration = useDocumentStore((state) => state.documentGeneration);
  const player = useClickPlayer(mnx, { releaseOtherAudio, documentGeneration });
  const [dialSettling, setDialSettling] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(false);
  const readerSettings = useReaderViewStore((state) => state.settings);
  /** Centered scroll for the screen `direction` screens away from `page`, or null past either end. */
  const readerScreen = useCallback(
    (page: number, direction: -1 | 0 | 1): ReaderScreen | null => {
      const canvas = activeCanvasRef.current;
      if (!canvas) return null;
      const columns = readerSettings.columns ?? 1;
      const displayList = canvas.getDisplayList();
      const offset = columns === 2 && displayList ? readerSpreadOffset(displayList) : 0;
      const slot = Math.floor((page + offset) / columns) * columns + columns * direction;
      if (slot < 0) return null;
      const target = Math.max(0, slot - offset);
      if (target >= canvas.getPageCount()) return null;
      const scroll = canvas.getPageScroll(target);
      return scroll && { page: target, ...scroll };
    },
    [activeCanvasRef, readerSettings.columns],
  );
  const [storedScoreSettings, setScoreSettings] = useState(DEFAULT_SCORE_SETTINGS);
  const scoreSettings = {
    ...storedScoreSettings,
    zoom: canvasZoom ?? storedScoreSettings.zoom,
    useWritten: clickUseWritten(storedScoreSettings, player.document),
  };
  const [settingsViews, setSettingsViews] = useState(player.document?.scoreViews);
  if (settingsViews !== player.document?.scoreViews) {
    setSettingsViews(player.document?.scoreViews);
    if (scoreSettings.viewIndex >= (player.document?.scoreViews.length ?? 0)) {
      setScoreSettings({ ...scoreSettings, viewIndex: 0, useWritten: undefined });
    }
  }
  const statusId = useId();
  const active = player.phase === "playing";
  const canStart = canStartClick(player, dialSettling);
  const toggle = () => {
    if (active && !player.busy) void player.stop();
    else if (!active && canStart) void player.play();
  };
  useClickSpaceShortcut(toggle);
  const { countingOff, barIndex, scorePosition } = clickCursor(player, active);
  const status = statusLabel(player.phase, player.busy, countingOff, player.tempoPercent, player.document);
  const selectedView = player.document?.scoreViews[scoreSettings.viewIndex];
  const zoomBeforePlayback = useRef<number | null>(null);

  useEffect(() => {
    if (active) {
      zoomBeforePlayback.current = activeCanvasRef.current?.getViewport().zoom ?? null;
    } else if (zoomBeforePlayback.current !== null) {
      activeCanvasRef.current?.setZoom(zoomBeforePlayback.current);
      zoomBeforePlayback.current = null;
    }
  }, [active, activeCanvasRef]);

  useEffect(() => {
    publishClickCanvasConfig({
      selectedScoreIndex: selectedView?.scoreIndex ?? 0,
      selectedPartIds: selectedView?.partId ? [selectedView.partId] : undefined,
      sourcePartIndex: selectedView?.partIndex,
      viewMode: readerSettings.responsive
        ? readerViewMode(readerSettings)
        : scoreSettings.viewMode === "spread-horizontal" || scoreSettings.viewMode === "horizontal"
          ? "spread-h"
          : scoreSettings.viewMode,
      pageSetup: selectedView?.pageSetup,
      fitToView: active || scoreSettings.fitMode !== "none",
      fitRequest: scoreSettings.fitRequest,
      useWritten: scoreSettings.useWritten,
      onSelectMeasure: player.selectScoreMeasure,
    });
  }, [
    active,
    selectedView,
    scoreSettings.viewMode,
    scoreSettings.fitMode,
    scoreSettings.fitRequest,
    scoreSettings.useWritten,
    player.selectScoreMeasure,
    readerSettings,
  ]);

  useEffect(() => {
    publishClickCanvasPlayback({ active, position: scorePosition });
  }, [active, scorePosition]);

  useEffect(() => () => publishClickCanvasPlayback({ active: false, position: null }), []);

  function changeScoreSettings(next: ClickScoreSettings): void {
    applyScoreSettings(next, scoreSettings, activeCanvasRef, setScoreSettings);
  }

  const toggleControls = () => setControlsVisible((visible) => !visible);
  const scoreControls = player.document ? (
    <ClickScoreControls settings={scoreSettings} onChange={changeScoreSettings} playing={active} />
  ) : null;
  usePublishClickDock(
    docked,
    scoreControls,
    player.document ? (
      <ClickDockedTransport
        player={player}
        active={active}
        canStart={canStart}
        barIndex={barIndex}
        controlsVisible={controlsVisible}
        onToggleControls={toggleControls}
        onTogglePlayback={toggle}
      />
    ) : null,
  );

  return (
    <>
      {player.document && (
        <ClickSettingsBar
          player={player}
          views={player.document.scoreViews}
          hidden={active}
          statusId={statusId}
          settings={scoreSettings}
          onSettingsChange={changeScoreSettings}
          controlsVisible={controlsVisible}
          onToggleControls={toggleControls}
          docked={docked}
        />
      )}
      {!docked && scoreControls}
      {createPortal(
        <div className={`${styles.controller} ${active ? styles.performing : ""}`} style={CONTROLLER_STYLE}>
          {!player.document && !player.error && (
            <p className={styles.empty}>Open or create a score to set up a click track.</p>
          )}
          {player.document && (
            <ClickScoreInteractions
              canvasRef={activeCanvasRef}
              enabled={scoreInteractionsEnabled(active, player.busy, dialSettling, readerSettings.responsive)}
              readerScreen={readerScreenTurns(readerSettings) ? readerScreen : undefined}
            />
          )}
          {(player.document || player.error || player.busy) && (
            <ClickControllerHost
              player={player}
              active={active}
              visible={showFloatingController(docked, controlsVisible, active, player.busy)}
              barIndex={barIndex}
              dialSettling={dialSettling}
              onSettlingChange={setDialSettling}
              toggle={toggle}
              status={
                <div id={statusId} className={styles.srOnly} role="status" aria-label="Playback status">
                  {status}
                </div>
              }
            />
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
