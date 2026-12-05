import { useMemo, type CSSProperties } from "react";
import { resolveChordSymbol, UNSUPPORTED_CHORD_MESSAGE, type Score } from "@viritura/core";
import type { DisplayList, SpatialIndex } from "@viritura/renderer";
import { Tooltip, type WriteViewMode } from "@viritura/ui";
import type { MeasureSelectionPoint } from "../../store/selectionStore";
import { canonicalChordSymbolId } from "../../score/ElementPath";
import { pointerToMeasure } from "./hitTesting";
import { chordSelectionPoint } from "./elementSelection";
import { computePagePlacements, placementCommandOffset } from "./viewportGeometry";
import type { ViewportInfo } from "./types";
import styles from "./UnsupportedChordOverlay.module.css";

interface UnsupportedChordOverlayProps {
  score: Score | null;
  displayList: DisplayList | null;
  spatialIndex: SpatialIndex | null;
  displayListVersion: number;
  viewport: ViewportInfo;
  viewMode: WriteViewMode;
  printPreview: boolean;
  selectedScoreIndex?: number;
  onSelect: (id: string, measureAnchor?: MeasureSelectionPoint) => void;
}

export function UnsupportedChordOverlay({
  score,
  displayList,
  spatialIndex,
  displayListVersion,
  viewport,
  viewMode,
  printPreview,
  selectedScoreIndex = 0,
  onSelect,
}: UnsupportedChordOverlayProps) {
  const warnings = useMemo(() => {
    if (printPreview || !score || !displayList || !spatialIndex || displayListVersion === 0) return [];
    const unsupported = new Set<string>();
    for (const [measureIndex, measure] of score.global.measures.entries()) {
      for (const [chordIndex, chord] of (measure.chordSymbols ?? []).entries()) {
        if (resolveChordSymbol(chord).status === "unsupported") {
          unsupported.add(`m${measureIndex}/chord${chordIndex}`);
        }
      }
    }
    if (unsupported.size === 0) return [];
    const renderedIds = new Set<string>();
    const collect = (id: string | null) => {
      if (id && unsupported.has(canonicalChordSymbolId(id) ?? "")) renderedIds.add(id);
    };
    for (const id of displayList.elementIds ?? []) collect(id);
    for (const box of displayList.elementBboxes ?? []) collect(box.elementId);
    const placements = computePagePlacements(displayList, viewMode);
    return [...renderedIds]
      .flatMap((id) => spatialIndex.getAllBBoxes(id))
      .map((box) => {
        const measureAnchor = pointerToMeasure(
          box.x + box.width / 2,
          box.y + box.height / 2,
          displayList.measureBounds,
        );
        const page = placements.find((p) => box.y >= p.engineYOffset && box.y < p.engineYOffset + p.height);
        const offset = page ? placementCommandOffset(page) : { dx: 0, dy: 0 };
        return { ...box, x: box.x + offset.dx, y: box.y + offset.dy, measureAnchor };
      });
  }, [score, displayList, spatialIndex, displayListVersion, viewMode, printPreview]);

  return (
    <div className={styles.root}>
      {warnings.map((box, index) => {
        const style: CSSProperties = {
          left: (box.x - viewport.scrollX) * viewport.zoom,
          top: (box.y - viewport.scrollY) * viewport.zoom,
          width: box.width * viewport.zoom,
          height: box.height * viewport.zoom,
        };
        return (
          <div key={`${box.id}:${index}`} className={styles.outline} style={style} data-chord-warning={box.id}>
            <Tooltip content={UNSUPPORTED_CHORD_MESSAGE}>
              {/* eslint-disable-next-line no-restricted-syntax -- positioned warning marker anchored to engine geometry, not a toolbar button. */}
              <button
                type="button"
                className={styles.marker}
                aria-label={UNSUPPORTED_CHORD_MESSAGE}
                onClick={() => {
                  if (box.measureAnchor && score) {
                    onSelect(box.id, chordSelectionPoint(score, box.measureAnchor, selectedScoreIndex, displayList));
                  } else onSelect(box.id);
                }}
              >
                <span aria-hidden="true">!</span>
              </button>
            </Tooltip>
          </div>
        );
      })}
    </div>
  );
}
