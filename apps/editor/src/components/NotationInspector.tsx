import { useMemo, useRef, useState, type CSSProperties } from "react";
import { useDocument, useDocumentActions, useDocumentStore } from "../store/DocumentContext";
import { useSelection, useSelectedElementType } from "../store/selectionStore";
import { resolveNotationSelectionTarget } from "../commands/notationInspectorCommands";

import { LayoutSection } from "./inspector/LayoutSection";
import { SystemInstructionProperties } from "../systemInstructions";
import { TempoRampInspector } from "../tempoRamps";
import { DirectionTextSections } from "./inspector/DirectionTextSections";
import { TieSection, SlurSection } from "./inspector/TieSlurSections";
import { GlissandoSection } from "./inspector/GlissandoSection";
import { HarpPedalSection } from "./inspector/HarpPedalSection";
import { GeneratedLabelSection } from "../generatedLabels";
import { BarlineSection, TrillSection, AccidentalDisplaySection } from "./inspector/BarlineSections";
import { ClefSection } from "./inspector/ClefSection";
import { MeasureRepeatInspector } from "./inspector/MeasureRepeatInspector";
import { ColorSection } from "./inspector/ColorSection";
import { NoteheadSection } from "./inspector/NoteheadSection";
import { NoteMarkingsSection } from "./inspector/NoteMarkingsSection";
import { useNoteMarkingHandler } from "./inspector/useNoteMarkingHandler";
import { PlaybackSection } from "./inspector/PlaybackSection";
import { usePlaybackOverrides } from "../playbackOverrides";
import { FermataSection } from "./inspector/FermataSection";
import { CaesuraSection } from "./inspector/CaesuraSection";
import { RestPositionSection } from "./inspector/RestPositionSection";
import { LyricSection } from "./inspector/LyricSection";
import { GroupingDisplaySection } from "./inspector/GroupingDisplaySection";
import { useGroupingDisplayInspector } from "./inspector/useGroupingDisplayInspector";
import { StaffMeterSection } from "./inspector/StaffMeterSection";
import { useStaffMeterInspector } from "./inspector/useStaffMeterInspector";
import { type InspectorSection } from "./inspector/notationInspectorMeta";
import { useInspectorAutoScroll, useTieSlurHandlers, useColorHandlers } from "./inspector/useNotationInspectorHooks";
import {
  useBarlineHandlers,
  useClefHandlers,
  useAccidentalAndTrillHandlers,
  useNoteheadHandler,
} from "./inspector/useNotationInspectorActions";
import { useNotationInspectorSelection } from "./inspector/useNotationInspectorSelection";
import { SelectedMarkingInspectors } from "./inspector/SelectedMarkingSections";
import { StaffConfigSection } from "./inspector/StaffConfigSection";
import { useStaffConfigInspector } from "./inspector/useStaffConfigInspector";
import { MAX_STAFF_LINES } from "../commands/staffConfigCommands";
import { useLyricInspector } from "./inspector/useLyricInspector";
import { MeasureNumberSection } from "./inspector/MeasureNumberSection";
import { useMeasureNumberInspector } from "./inspector/useMeasureNumberInspector";
import { TimeSignatureSection } from "./inspector/TimeSignatureSection";
import { useTimeSignatureInspector } from "./inspector/useTimeSignatureInspector";
import { BeamSection } from "./inspector/BeamSection";
import { useBeamInspector } from "./inspector/useBeamInspector";

import { HorizonTextFrames, TextFramesPanel } from "./textFrames";
import { LyricsPanel } from "./lyrics/LyricsPanel";
import { scoreHasLyrics } from "../lyrics";
import { useOverlayStore } from "../store/overlayStore";
import { PanelHeader } from "@viritura/ui";
import { MousePointer2 } from "lucide-react";
import { isHarpInstrumentAt } from "@viritura/core";

interface NotationInspectorProps {
  preferredSection?: InspectorSection | null;
  /** Horizon view hides page-placed text frames; list and edit them alongside the selection. */
  horizonTextFrames?: boolean;
  showLyricLineControls?: boolean;
}

function NotationInspectorEmptyState({
  horizonTextFrames,
  frameSelected,
  showLyricLineControls,
}: {
  horizonTextFrames?: boolean;
  frameSelected: boolean;
  showLyricLineControls?: boolean;
}) {
  return (
    <aside style={panelStyle} data-testid="notation-inspector">
      <PanelHeader title="Notation Properties" />
      <div className="viritura-scroll" style={bodyStyle}>
        {!frameSelected && (
          <div style={emptyStateStyle}>
            <MousePointer2 size={24} strokeWidth={1.5} aria-hidden="true" />
            <strong style={emptyTitleStyle}>No current selection</strong>
            <p style={emptyDescriptionStyle}>
              Select a note, marking, barline, or other score element to view and edit its notation details here.
            </p>
          </div>
        )}
        {horizonTextFrames ? <HorizonTextFrames /> : <TextFramesPanel />}
        {showLyricLineControls && <LyricsPanel embedded />}
      </div>
    </aside>
  );
}

// eslint-disable-next-line complexity, max-lines-per-function -- The inspector composes independent property sections whose visibility mirrors selection capabilities.
export function NotationInspector(_props: NotationInspectorProps = {}) {
  const selection = useSelection();
  const selectedElementType = useSelectedElementType();
  const { score: paintedScore } = useDocument();
  const score = useDocumentStore((state) =>
    selectedElementType === "chord-symbol" || selectedElementType === "harp-pedal"
      ? (state.workingScore ?? state.score)
      : paintedScore,
  );
  const { updateScore, commitPatches } = useDocumentActions();
  const [focusedSection, setFocusedSection] = useState<InspectorSection | null>(null);
  const tieSectionRef = useRef<HTMLFieldSetElement | null>(null);
  const slurSectionRef = useRef<HTMLFieldSetElement | null>(null);
  const layoutSectionRef = useRef<HTMLFieldSetElement | null>(null);

  const target = useMemo(() => {
    if (!score) return null;
    return resolveNotationSelectionTarget(selection, score);
  }, [selection, score]);
  const harpPedalDefault = Boolean(
    target &&
    score &&
    score.parts[target.partIndex] &&
    isHarpInstrumentAt(score.parts[target.partIndex]!, target.measureIndex),
  );

  const {
    selectedEvent,
    selectedNotehead: selectedNoteheadData,
    selectedNote,
    selectedTie,
    selectedSlur,
    selectedGlissando,
    selectedTrill,
    selectedContent,
    isTuplet,
    isEvent,
  } = useNotationInspectorSelection(selection, score, target);

  const staffConfig = useStaffConfigInspector({ score, selection, commitPatches });
  const lyric = useLyricInspector({ score, selection, updateScore });
  const isLyricSelected = lyric.selected !== null;
  const lyricMode = useOverlayStore((state) => state.lyricMode);
  const hasLyrics = useMemo(() => (score ? scoreHasLyrics(score) : false), [score]);
  // Lyric line settings are noise until the score has lyrics or the user is entering/editing them.
  const showLyricsPanel = Boolean(_props.showLyricLineControls) && (lyricMode || isLyricSelected || hasLyrics);
  const groupingDisplay = useGroupingDisplayInspector({ score, target, selection, updateScore });
  const staffMeter = useStaffMeterInspector({ score, target, selection, updateScore });
  const measureNumber = useMeasureNumberInspector({ score, target, selection, updateScore });
  const timeSignature = useTimeSignatureInspector({
    score,
    target,
    isTimeSignatureSelected: selectedElementType === "time-signature",
    updateScore,
  });
  const beam = useBeamInspector({ score, selection, updateScore });

  const {
    currentBarlineType,
    hasRepeatStart,
    hasRepeatEnd,
    repeatEndTimes,
    handleBarlineTypeChange,
    handleToggleRepeatStart,
    handleToggleRepeatEnd,
    handleRepeatEndTimesChange,
  } = useBarlineHandlers({ score, target, updateScore }, selectedElementType === "barline");

  const { clefHidden, handleClefHiddenChange } = useClefHandlers(
    { score, target, updateScore },
    selectedElementType === "clef",
  );

  const {
    handleAccidentalDisplayModeChange,
    handleAccidentalEnclosureChange,
    handleTrillAccidentalChange,
    handleTrillExtensionVisibleChange,
    canEnableTrillExtension,
  } = useAccidentalAndTrillHandlers({ score, target, updateScore, commitPatches });

  const {
    notehead: selectedNotehead,
    handleNoteheadChange,
    slashNotation,
    handleSlashNotationChange,
  } = useNoteheadHandler({ score, target, updateScore });
  const noteMarkingHandlers = useNoteMarkingHandler({
    score,
    selection,
    updateScore,
  });
  const playbackOverrides = usePlaybackOverrides({ score, selection, updateScore });
  const {
    selectionTarget: colorTarget,
    colorInput,
    setColorInput,
    colorError,
    setColorError,
    applySelectedColor,
  } = useColorHandlers({ score, target, updateScore });

  useInspectorAutoScroll({
    preferredSection: _props.preferredSection,
    selectedElementType,
    tieSectionRef,
    slurSectionRef,
    layoutSectionRef,
    setFocusedSection,
  });

  const {
    tieError,
    slurError,
    handleTieTargetChange,
    handleTieTargetTypeChange,
    handleTieSideChange,
    handleTieLvChange,
    handleSlurTargetChange,
    handleSlurSideChange,
    handleSlurSideEndChange,
    handleSlurLineTypeChange,
    handleSlurStartNoteChange,
    handleSlurEndNoteChange,
    glissandoError,
    handleGlissandoTargetChange,
    handleGlissandoKindChange,
    handleGlissandoStyleChange,
    handleGlissandoPlaybackTypeChange,
    handleGlissandoTextVisibleChange,
    handleGlissandoTextChange,
  } = useTieSlurHandlers({ score, target, glissando: selectedGlissando, updateScore });

  if (
    !target &&
    !staffConfig.target &&
    !measureNumber.isAvailable &&
    !beam.isAvailable &&
    !playbackOverrides.summary &&
    selection.kind !== "measure" &&
    selection.kind !== "range"
  ) {
    return (
      <NotationInspectorEmptyState
        horizonTextFrames={_props.horizonTextFrames}
        frameSelected={selectedElementType === "text-frame"}
        showLyricLineControls={showLyricsPanel}
      />
    );
  }

  const selectionSubtitle = target
    ? /^tempo\d+$/.test(target.elementType)
      ? `Selected: tempo in bar ${target.measureIndex + 1}`
      : `Selected: ${selectedElementType ?? target.elementType} (${target.elementId})`
    : staffConfig.target
      ? staffConfig.target.endMeasureIndex > staffConfig.target.measureIndex
        ? `Selected: bars ${staffConfig.target.measureIndex + 1}-${staffConfig.target.endMeasureIndex + 1}, staff ${staffConfig.target.staff}`
        : `Selected: bar ${staffConfig.target.measureIndex + 1}, staff ${staffConfig.target.staff}`
      : measureNumber.isAvailable
        ? `Selected: bar ${measureNumber.measureIndex! + 1}`
        : beam.isAvailable || !playbackOverrides.summary
          ? `Selected: ${beam.selectedEventCount} events`
          : `Selected: ${playbackOverrides.summary.eventCount} notes`;

  return (
    <aside style={panelStyle} data-testid="notation-inspector">
      <PanelHeader title="Notation Properties" subtitle={selectionSubtitle} />
      <div className="viritura-scroll" style={bodyStyle}>
        <BeamSection state={beam} />
        {score && target?.elementType === "harp-pedal" && (
          <HarpPedalSection score={score} target={target} updateScore={updateScore} />
        )}
        {score && target && (
          <GeneratedLabelSection score={score} elementId={target.elementId} updateScore={updateScore} />
        )}
        {score && <TempoRampInspector score={score} selection={selection} updateScore={updateScore} />}

        {score && target && (target.elementType === "system-text" || /^tempo\d+$/.test(target.elementType)) && (
          <SystemInstructionProperties key={target.elementId} score={score} target={target} updateScore={updateScore} />
        )}

        {(target || selection.kind === "measure") && (
          <DirectionTextSections score={score} target={target} updateScore={updateScore} />
        )}

        {lyric.selected && (
          <LyricSection
            key={`${target?.elementId}:${lyric.selected.line.text}`}
            text={lyric.selected.line.text}
            syllabicType={lyric.selected.line.type ?? "whole"}
            lineId={lyric.selected.lineId}
            lineOptions={lyric.lineOptions}
            extenderMode={
              lyric.selected.line.extender?.show === false ? "hide" : lyric.selected.line.extender ? "show" : "auto"
            }
            extenderTarget={lyric.selected.line.extender?.target}
            extenderTargetOptions={lyric.extenderTargetOptions}
            extenderDiagnostic={lyric.extenderDiagnostic}
            onTextChange={lyric.handleTextChange}
            onSyllabicTypeChange={lyric.handleSyllabicTypeChange}
            onLineChange={lyric.handleLineChange}
            onExtenderModeChange={lyric.handleExtenderModeChange}
            onExtenderTargetChange={lyric.handleExtenderTargetChange}
          />
        )}

        {target && (
          <SelectedMarkingInspectors
            score={score}
            target={target}
            selectedElementType={selectedElementType}
            selectedEvent={selectedEvent}
            updateScore={updateScore}
          />
        )}

        {selectedElementType === "barline" && (
          <BarlineSection
            focusedSection={focusedSection}
            currentBarlineType={currentBarlineType}
            hasRepeatEnd={hasRepeatEnd}
            hasRepeatStart={hasRepeatStart}
            repeatEndTimes={repeatEndTimes}
            onBarlineTypeChange={handleBarlineTypeChange}
            onToggleRepeatEnd={handleToggleRepeatEnd}
            onToggleRepeatStart={handleToggleRepeatStart}
            onRepeatEndTimesChange={handleRepeatEndTimesChange}
          />
        )}

        {selectedElementType === "clef" && (
          <ClefSection focusedSection={focusedSection} hidden={clefHidden} onHiddenChange={handleClefHiddenChange} />
        )}

        {measureNumber.isAvailable && measureNumber.measureIndex !== null && (
          <MeasureNumberSection
            key={`${measureNumber.measureIndex}:${measureNumber.value ?? "auto"}`}
            measureIndex={measureNumber.measureIndex}
            value={measureNumber.value}
            error={measureNumber.error}
            onChange={measureNumber.setValue}
          />
        )}

        {timeSignature.isAvailable && timeSignature.time && (
          <TimeSignatureSection
            count={timeSignature.time.count}
            unit={timeSignature.time.unit}
            display={timeSignature.display}
            onDisplayChange={timeSignature.setDisplay}
            onRemove={timeSignature.remove}
          />
        )}

        {selectedElementType === "time-signature" && <GroupingDisplaySection state={groupingDisplay} />}
        {selectedElementType === "time-signature" && (
          <StaffMeterSection
            key={`${staffMeter.partIndex}:${staffMeter.measureIndex}:${staffMeter.staff}:${staffMeter.effective?.timeSignature.count}:${staffMeter.effective?.timeSignature.unit}:${staffMeter.effective?.synchronization}`}
            state={staffMeter}
          />
        )}

        {staffConfig.target && (
          <StaffConfigSection
            key={`${staffConfig.target.partId}:${staffConfig.target.measureIndex}:${staffConfig.target.endMeasureIndex}:${staffConfig.target.staff}:${staffConfig.lines}`}
            lines={staffConfig.lines}
            staff={staffConfig.target.staff}
            startMeasureNumber={staffConfig.target.measureIndex + 1}
            endMeasureNumber={staffConfig.target.endMeasureIndex + 1}
            maxLines={MAX_STAFF_LINES}
            origin={staffConfig.origin}
            hasChangesInSelection={staffConfig.hasChangesInSelection}
            onLinesChange={staffConfig.setLines}
            onClear={staffConfig.clear}
          />
        )}

        {target && (
          <MeasureRepeatInspector
            score={score}
            target={target}
            focusedSection={focusedSection}
            updateScore={updateScore}
          />
        )}

        {!isLyricSelected && selectedTie && (
          <TieSection
            tie={selectedTie}
            focusedSection={focusedSection}
            sectionRef={tieSectionRef}
            error={tieError}
            onTargetChange={handleTieTargetChange}
            onTargetTypeChange={handleTieTargetTypeChange}
            onSideChange={handleTieSideChange}
            onLvChange={handleTieLvChange}
          />
        )}

        {!isLyricSelected && selectedSlur && (
          <SlurSection
            slur={selectedSlur}
            focusedSection={focusedSection}
            sectionRef={slurSectionRef}
            error={slurError}
            onTargetChange={handleSlurTargetChange}
            onSideChange={handleSlurSideChange}
            onSideEndChange={handleSlurSideEndChange}
            onLineTypeChange={handleSlurLineTypeChange}
            onStartNoteChange={handleSlurStartNoteChange}
            onEndNoteChange={handleSlurEndNoteChange}
          />
        )}

        {!isLyricSelected && selectedGlissando && (
          <GlissandoSection
            key={`${target?.elementId}:${selectedGlissando.target}`}
            glissando={selectedGlissando}
            harpPedalDefault={harpPedalDefault}
            focusedSection={focusedSection}
            error={glissandoError}
            onTargetChange={handleGlissandoTargetChange}
            onKindChange={handleGlissandoKindChange}
            onStyleChange={handleGlissandoStyleChange}
            onPlaybackTypeChange={handleGlissandoPlaybackTypeChange}
            onTextVisibleChange={handleGlissandoTextVisibleChange}
            onTextChange={handleGlissandoTextChange}
          />
        )}

        {selectedElementType === "trill" && selectedTrill && (
          <TrillSection
            accidental={selectedTrill.accidental}
            showExtension={selectedTrill.extension !== undefined}
            canEnableExtension={canEnableTrillExtension}
            onAccidentalChange={handleTrillAccidentalChange}
            onExtensionVisibleChange={handleTrillExtensionVisibleChange}
          />
        )}

        {!isLyricSelected && target && <FermataSection />}
        <CaesuraSection />
        {!isLyricSelected && target && (
          <RestPositionSection score={score} target={target} event={selectedEvent} updateScore={updateScore} />
        )}

        {!isLyricSelected && (isTuplet || isEvent) && (
          <LayoutSection
            score={score}
            target={target}
            updateScore={updateScore}
            focusedSection={focusedSection}
            sectionRef={layoutSectionRef}
            selectedContent={selectedContent}
            isTuplet={isTuplet}
            isEvent={isEvent}
            staffCount={score?.parts[target?.partIndex ?? -1]?.staves ?? 1}
            disabled={false}
          />
        )}

        {!isLyricSelected && selectedNote && (
          <AccidentalDisplaySection
            note={selectedNote}
            onModeChange={handleAccidentalDisplayModeChange}
            onEnclosureChange={handleAccidentalEnclosureChange}
          />
        )}

        {!isLyricSelected &&
          (selectedElementType === "note" || selectedElementType === "event") &&
          selectedNoteheadData && (
            <NoteMarkingsSection
              enclosure={selectedNoteheadData.markings?.enclosure}
              onEnclosureChange={noteMarkingHandlers.setEnclosure}
            />
          )}

        {!isLyricSelected && playbackOverrides.summary && (
          <PlaybackSection
            key={JSON.stringify(playbackOverrides.summary.offsetMs)}
            summary={playbackOverrides.summary}
            onChange={playbackOverrides.apply}
          />
        )}

        {!isLyricSelected && isEvent && selectedNotehead !== null && (
          <NoteheadSection
            notehead={selectedNotehead}
            onNoteheadChange={handleNoteheadChange}
            slashNotation={slashNotation}
            onSlashNotationChange={handleSlashNotationChange}
          />
        )}

        {colorTarget && (
          <ColorSection
            key={target?.elementId}
            disabled={false}
            targetLabel={colorTarget.label}
            colorInput={colorInput}
            colorError={colorError}
            onColorInputChange={(value) => {
              setColorInput(value);
              if (colorError) setColorError(null);
            }}
            onApplyColor={applySelectedColor}
          />
        )}

        {_props.horizonTextFrames ? <HorizonTextFrames /> : <TextFramesPanel />}
        {showLyricsPanel && <LyricsPanel embedded />}
      </div>
    </aside>
  );
}

const panelStyle: CSSProperties = {
  width: "100%",
  height: "100%",
  boxSizing: "border-box",
  background: "transparent",
  display: "flex",
  flexDirection: "column",
  color: "var(--text)",
};

const bodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  padding: "12px 16px 16px",
  overflowY: "auto",
  overflowX: "hidden",
  display: "flex",
  flexDirection: "column",
  gap: "var(--space-4)",
};

const emptyStateStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "var(--space-2)",
  padding: "var(--space-5)",
  color: "var(--text-muted)",
  textAlign: "center",
};

const emptyTitleStyle: CSSProperties = {
  color: "var(--text)",
  fontSize: "var(--type-control-size)",
  fontWeight: "var(--type-heading-weight)",
};

const emptyDescriptionStyle: CSSProperties = {
  maxWidth: "28ch",
  margin: 0,
  fontSize: "var(--type-small-size)",
  lineHeight: 1.5,
};
