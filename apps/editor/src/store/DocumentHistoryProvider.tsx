import { useCallback, useRef, type ReactNode } from "react";
import { toast } from "sonner";
import { parseMnx } from "@viritura/format";
import { HistoryProvider } from "./HistoryContext";
import { useDocumentStore, useDocumentStoreApi } from "./DocumentContext";
import { noteInputActions, type CursorPosition } from "./noteInputStore";

/**
 * Document-scoped undo history shared by every activity that edits or
 * replaces the open score (Write, Review, and the views that share Write's
 * canvas). Must sit inside `DocumentProvider`.
 */
export function DocumentHistoryProvider({ children }: { children: ReactNode }) {
  const store = useDocumentStoreApi();
  const loadScore = useDocumentStore((s) => s.loadScore);
  // The history store captures its initial snapshot once, so no subscription is needed.
  const initialMnxRef = useRef(store.getState().mnxJson);

  const handleRestore = useCallback(
    (restoredJson: string, cursorPosition?: CursorPosition | null) => {
      try {
        const score = parseMnx(JSON.parse(restoredJson));
        loadScore(score, undefined, restoredJson, true);
        if (cursorPosition === null) {
          noteInputActions.clearCursor();
        } else if (cursorPosition !== undefined) {
          noteInputActions.setCursor(cursorPosition);
        }
      } catch (err) {
        console.error("Failed to restore from history:", err);
        toast.error("Failed to restore from history");
      }
    },
    [loadScore],
  );

  return (
    // eslint-disable-next-line react-hooks/refs -- intentional ref-bag pattern; refs hold stable identity, not render-time state
    <HistoryProvider initialMnxJson={initialMnxRef.current || undefined} onRestore={handleRestore}>
      {children}
    </HistoryProvider>
  );
}
