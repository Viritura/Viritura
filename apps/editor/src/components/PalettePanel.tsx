import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { getEventNoteheads } from "@viritura/core";
import { PromptDialog } from "@viritura/ui";
import { useNoteInputStore } from "../store/noteInputStore";
import { useSelection } from "../store/selectionStore";
import { keyboardRegistry } from "../keyboard/KeyboardRegistry";
import { useDocumentStoreApi, useDocumentStore } from "../store/DocumentContext";
import { SystemInstructionPopover, saveSystemInstruction } from "../systemInstructions";
import { getEventAtLocation, resolveEventFromSubElement, resolveEventLocation } from "../score/ElementPath";
import { useViewStateStore } from "../store/viewStateStore";
import {
  usePaletteEditorActions,
  usePaletteConnectionActions,
  usePaletteStructureActions,
  usePaletteRhythmActions,
  usePaletteMarkingActions,
  usePaletteDirectionActions,
  usePaletteTextActions,
  createPaletteSections,
  usePalettePanelState,
  PalettePanelContent,
} from "./palette-panel";
import type { PaletteInstructionEntry, PalettePromptState, PalettePanelProps } from "./palette-panel";
import type { ArticulationType } from "../commands/articulationCommands";

export function PalettePanel({
  openSectionRequest,
  getCurrentPageIndex,
  onTextFrameCreated,
  onOpenLyricsProperties,
}: PalettePanelProps = {}) {
  const active = useNoteInputStore((state) => state.active);
  // Keep the high-frequency note-input cursor slices out of the panel subscription.
  const inputTieActive = useNoteInputStore((state) => state.tieActive);
  const inputSlurActive = useNoteInputStore((state) => state.slurActive);
  const selection = useSelection();
  const store = useDocumentStoreApi();
  const updateScore = useDocumentStore((state) => state.updateScore);
  const docScore = useDocumentStore((state) => state.score);
  const selectedScoreIndex = useViewStateStore((state) => state.selectedScoreIndex);

  const [promptState, setPromptState] = useState<PalettePromptState>({
    open: false,
    title: "",
    initialValue: "",
    type: "text",
    allowEmpty: true,
    onSubmit: () => {},
  });
  const closePrompt = () => setPromptState((previous) => ({ ...previous, open: false }));
  const [instructionEntry, setInstructionEntry] = useState<PaletteInstructionEntry | null>(null);

  const selectedEventMarkings = useMemo(() => {
    if (active || selection.kind !== "single" || !docScore) return null;
    const location = resolveEventLocation(selection.elementId, docScore);
    if (!location) return null;
    const event = getEventAtLocation(docScore, location);
    if (!event || !("markings" in event)) return null;
    return (event as unknown as Record<string, unknown>).markings as Record<string, unknown> | undefined;
  }, [active, selection, docScore]);

  const selectedNoteMarkings = useMemo(() => {
    if (active || selection.kind !== "single" || selection.elementType !== "note" || !docScore) return null;
    const location = resolveEventFromSubElement(selection.elementId, docScore);
    if (!location || location.noteIndex === undefined) return null;
    const event = getEventAtLocation(docScore, location);
    return event?.type === "event" ? (event.notes?.[location.noteIndex]?.markings ?? null) : null;
  }, [active, selection, docScore]);

  const { tieActive, slurActive, lvActive } = useMemo(() => {
    if (active) return { tieActive: inputTieActive, slurActive: inputSlurActive, lvActive: false };
    if (selection.kind !== "single" || !docScore) {
      return { tieActive: false, slurActive: false, lvActive: false };
    }
    const location = resolveEventFromSubElement(selection.elementId, docScore);
    if (!location) return { tieActive: false, slurActive: false, lvActive: false };
    const event = getEventAtLocation(docScore, location);
    if (!event || event.type !== "event") return { tieActive: false, slurActive: false, lvActive: false };
    const noteheads = getEventNoteheads(event);
    const notes =
      location.noteIndex === undefined ? noteheads : noteheads.slice(location.noteIndex, location.noteIndex + 1);
    return {
      tieActive: !!notes?.some((note) => note.ties?.some((tie) => !tie.lv)),
      slurActive: !!(event.slurs && event.slurs.length > 0),
      lvActive: !!notes?.some((note) => note.ties?.some((tie) => tie.lv === true)),
    };
  }, [active, inputTieActive, inputSlurActive, selection, docScore]);

  const editorActions = usePaletteEditorActions({ active, selectedScoreIndex, store, updateScore });
  const structureActions = usePaletteStructureActions({
    store,
    updateScore,
    getEditorState: editorActions.getEditorState,
    openPrompt: setPromptState,
  });
  const rhythmActions = usePaletteRhythmActions({
    active,
    selectedScoreIndex,
    store,
    updateScore,
    applySelectionScore: editorActions.applySelectionScore,
    openPrompt: setPromptState,
  });
  const markingActions = usePaletteMarkingActions({
    selectedScoreIndex,
    store,
    updateScore,
    applySelectionScore: editorActions.applySelectionScore,
  });
  const connectionActions = usePaletteConnectionActions({ active, selectedScoreIndex, store, updateScore });
  const directionActions = usePaletteDirectionActions({
    active,
    selectedScoreIndex,
    store,
    updateScore,
    applySelectionScore: editorActions.applySelectionScore,
    computeSpannerPositions: editorActions.computeSpannerPositions,
  });
  const textActions = usePaletteTextActions({
    selectedScoreIndex,
    store,
    updateScore,
    openPrompt: setPromptState,
    openInstruction: setInstructionEntry,
  });

  const onArticulationKey = useEffectEvent((articulation: ArticulationType) => {
    markingActions.handleArticulation(articulation)();
  });
  // Keep these shortcuts registered even when search hides or collapse unmounts their section.
  useEffect(() => {
    const articulationMap: Record<string, ArticulationType> = {
      Z: "staccato",
      X: "tenuto",
      C: "accent",
      V: "strongAccent",
      B: "staccatissimo",
    };
    const teardowns = Object.entries(articulationMap).map(([key, articulation]) =>
      keyboardRegistry.register({
        id: `palette.articulation.${articulation}`,
        key,
        context: "normal",
        handler: () => onArticulationKey(articulation),
      }),
    );
    return () => teardowns.forEach((teardown) => teardown());
  }, []);

  const {
    searchQuery,
    setSearchQuery,
    matchesSearch,
    visibility,
    paletteOrder,
    setPaletteOrder,
    openMap,
    setOpenMap,
    dismissedOpenRequests,
    setDismissedOpenRequests,
    dndSensors,
  } = usePalettePanelState();
  const categories = createPaletteSections({
    searchQuery,
    matchesSearch,
    visibility,
    actions: {
      structure: structureActions,
      rhythm: rhythmActions,
      connections: connectionActions,
      markings: markingActions,
      directions: directionActions,
      text: textActions,
    },
    selectedEventMarkings: selectedEventMarkings ?? null,
    selectedNoteMarkings,
    tieActive,
    slurActive,
    lvActive,
    getCurrentPageIndex,
    onTextFrameCreated,
    onOpenLyricsProperties,
  });

  return (
    <>
      <PalettePanelContent
        categories={categories}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        paletteOrder={paletteOrder}
        setPaletteOrder={setPaletteOrder}
        openMap={openMap}
        setOpenMap={setOpenMap}
        dismissedOpenRequests={dismissedOpenRequests}
        setDismissedOpenRequests={setDismissedOpenRequests}
        dndSensors={dndSensors}
        openSectionRequest={openSectionRequest}
      />
      {instructionEntry && (
        <SystemInstructionPopover
          instruction={instructionEntry.instruction}
          position={instructionEntry.position}
          onClose={() => setInstructionEntry(null)}
          onSubmit={(instruction) => {
            const score = store.getState().score;
            if (score) updateScore(saveSystemInstruction(score, instructionEntry.measureIndex, instruction));
          }}
        />
      )}
      <PromptDialog
        open={promptState.open}
        onClose={closePrompt}
        onSubmit={promptState.onSubmit}
        title={promptState.title}
        initialValue={promptState.initialValue}
        type={promptState.type}
        allowEmpty={promptState.allowEmpty}
      />
    </>
  );
}
