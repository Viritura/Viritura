import { parseMnx } from "@viritura/format";
import { hasUnsavedChanges, type DocumentStore } from "../../../store/documentStore";
import { useProjectStore } from "../../../store/projectStore";

const PULL_READ_ONLY_REASON = "Pulling GitHub versions. Please wait before editing.";

export async function pullProjectScore(
  store: DocumentStore,
  resetHistory: (json: string) => void,
  corsProxy: string,
): Promise<boolean> {
  const initial = store.getState();
  if (hasUnsavedChanges(initial)) throw new Error("Save your score before pulling GitHub versions.");
  if (initial.readOnlyReason) throw new Error(initial.readOnlyReason);
  const adapter = useProjectStore.getState().adapter;
  if (!adapter?.isVersioned()) throw new Error("Open a versioned project before pulling from GitHub.");
  const requireCurrentDocument = () => {
    const current = store.getState();
    if (
      useProjectStore.getState().adapter !== adapter ||
      current.documentGeneration !== initial.documentGeneration ||
      current.scoreRevision !== initial.scoreRevision ||
      hasUnsavedChanges(current) ||
      current.readOnlyReason !== PULL_READ_ONLY_REASON
    ) {
      throw new Error("The open score changed while pulling. The newer score in the editor has been kept.");
    }
  };
  let parsed: ReturnType<typeof parseMnx> | null = null;
  initial.setReadOnly(PULL_READ_ONLY_REASON);
  try {
    const json = await useProjectStore.getState().pullRemote({
      corsProxy,
      beforeApply: (scoreJson) => {
        requireCurrentDocument();
        parsed = parseMnx(JSON.parse(scoreJson));
      },
      afterApply: (scoreJson) => {
        requireCurrentDocument();
        if (!parsed) throw new Error("The pulled score was not validated. Reopen the project before continuing.");
        store.getState().loadScore(parsed, initial.fileName, scoreJson);
        resetHistory(store.getState().mnxJson);
      },
    });
    return json !== null;
  } finally {
    const current = store.getState();
    if (current.documentGeneration === initial.documentGeneration && current.readOnlyReason === PULL_READ_ONLY_REASON) {
      current.setReadOnly(null);
    }
  }
}
