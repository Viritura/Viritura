import type { ReactNode } from "react";
import type { PartMeasure, Score, SystemText } from "@viritura/core";
import type { useDocumentStoreApi } from "../../store/DocumentContext";
import type { SelectionState } from "../../store/selectionStore";
import type { PaletteItem, SpannerTarget } from "../palette";

export interface PalettePanelProps {
  openSectionRequest?: { id: string; requestId: number } | null;
  getCurrentPageIndex?: () => number;
  onTextFrameCreated?: () => void;
  onOpenLyricsProperties?: () => void;
}

export interface PalettePromptState {
  open: boolean;
  title: string;
  initialValue: string;
  type: "text" | "number";
  allowEmpty: boolean;
  onSubmit: (value: string) => boolean | void;
}

export interface PaletteInstructionEntry {
  measureIndex: number;
  instruction: SystemText;
  position: { x: number; y: number };
}

export interface PaletteSectionDefinition {
  id: string;
  title: string;
  shortcut?: string;
  show: boolean;
  render: () => ReactNode;
}

export interface PaletteSectionSearch {
  query: string;
  matchesSearch: (item: PaletteItem) => boolean;
}

export interface PaletteSectionVisibility {
  articulations: boolean;
  bowDirections: boolean;
  noteMarkings: boolean;
  dynamics: boolean;
  breath: boolean;
  tuplets: boolean;
  ornaments: boolean;
  arpeggios: boolean;
  tremolos: boolean;
  text: boolean;
  lines: boolean;
  connections: boolean;
  repeatsNavigation: boolean;
}

export type PaletteDocumentStore = ReturnType<typeof useDocumentStoreApi>;
export type PaletteUpdateScore = (score: Score) => void;
export type PaletteSelectionTransform = (score: Score, selection: SelectionState) => Score | null;

export interface PaletteEditorState {
  score: Score;
  elementId: string | null;
}

export interface PaletteSpannerEnd {
  measure: string;
  position: { fraction: [number, number] };
}

export type PaletteSpannerMutator = (
  draft: Score,
  target: SpannerTarget,
  partMeasure: PartMeasure,
  position: { fraction: [number, number] },
  end: PaletteSpannerEnd,
) => void;
