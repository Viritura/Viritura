import { useEffect, useRef } from "react";
import type { CursorPosition } from "../store/noteInputStore";
import { useNoteInputStore } from "../store/noteInputStore";
import type { useDocumentStoreApi } from "../store/DocumentContext";
import { describeHistoryChange } from "../store/historyDescription";

type DocumentStoreApi = ReturnType<typeof useDocumentStoreApi>;
type PushState = (
  mnxJson: string,
  description: string,
  cursorBefore?: CursorPosition | null,
  cursorAfter?: CursorPosition | null,
) => void;
type ResetHistory = (mnxJson: string) => void;
type SyncCurrentMnxJson = (mnxJson: string) => void;

interface UseMnxChangeReporterParams {
  store: DocumentStoreApi;
  onMnxChange?: ((mnx: string) => void) | undefined;
  onFirstLoad?: ((mnx: string) => void) | undefined;
  pushState: PushState;
  resetHistory?: ResetHistory;
  syncCurrentMnxJson?: SyncCurrentMnxJson;
}

/**
 * Subscribes to the document store and fires:
 * - `onMnxChange` whenever the serialized MNX changes
 * - `onFirstLoad` once, on the first non-empty MNX seen
 * - `pushState` (history snapshot) whenever the change came from a user edit
 *
 * Uses refs internally so changes to the callbacks/noteInputState don't
 * tear down and rebuild the subscription on every render.
 */
export function useMnxChangeReporter(params: UseMnxChangeReporterParams): void {
  const { store, onMnxChange, onFirstLoad, pushState, resetHistory, syncCurrentMnxJson } = params;
  const onMnxChangeRef = useRef(onMnxChange);
  onMnxChangeRef.current = onMnxChange;
  const onFirstLoadRef = useRef(onFirstLoad);
  onFirstLoadRef.current = onFirstLoad;
  const pushStateRef = useRef(pushState);
  pushStateRef.current = pushState;
  const resetHistoryRef = useRef(resetHistory);
  resetHistoryRef.current = resetHistory;
  const syncCurrentMnxJsonRef = useRef(syncCurrentMnxJson);
  syncCurrentMnxJsonRef.current = syncCurrentMnxJson;

  useEffect(() => {
    let firstLoadDone = false;
    let prevMnx = store.getState().mnxJson;
    let prevDocumentGeneration = store.getState().documentGeneration;
    let prevMeasures = (store.getState().workingScore ?? store.getState().score)?.global.measures;

    if (prevMnx) {
      onMnxChangeRef.current?.(prevMnx);
      firstLoadDone = true;
      onFirstLoadRef.current?.(prevMnx);
    }

    return store.subscribe((state) => {
      const { mnxJson: currentMnx, dirty: currentDirty, documentGeneration } = state;
      if (state.lastChangeOrigin === "remote" && currentMnx) {
        syncCurrentMnxJsonRef.current?.(currentMnx);
      }
      const openedNewDocument = documentGeneration !== prevDocumentGeneration;
      prevDocumentGeneration = documentGeneration;
      if (openedNewDocument && currentMnx) {
        resetHistoryRef.current?.(currentMnx);
      }
      if (!currentMnx || currentMnx === prevMnx) return;

      const measures = (state.workingScore ?? state.score)?.global.measures;
      const previousMeasures = prevMeasures;
      prevMeasures = measures;
      if (!openedNewDocument && currentDirty && state.lastChangeOrigin !== "remote") {
        const cursorBefore = state.lastEditCursorBefore;
        const patches = state.lastCommittedPatches;
        queueMicrotask(() => {
          const cursorAfter = useNoteInputStore.getState().cursorPosition;
          pushStateRef.current(
            currentMnx,
            describeHistoryChange(patches, cursorBefore, cursorAfter, measures, previousMeasures),
            cursorBefore,
            cursorAfter,
          );
        });
      }

      onMnxChangeRef.current?.(currentMnx);
      if (!firstLoadDone) {
        firstLoadDone = true;
        onFirstLoadRef.current?.(currentMnx);
      }

      prevMnx = currentMnx;
    });
  }, [store]);
}
