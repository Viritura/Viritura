import { useShallow } from "zustand/shallow";
import { useDocumentStore } from "../store/DocumentContext";
import type { WorkspaceModeKind } from "./workspaceMode";

export function useAppModeDocument(mode: WorkspaceModeKind | undefined) {
  return useDocumentStore(
    useShallow((state) => ({
      documentScore: mode === "engrave" || mode === "publish" ? state.score : null,
      clickMnx: mode === "click" ? state.mnxJson : "",
    })),
  );
}
