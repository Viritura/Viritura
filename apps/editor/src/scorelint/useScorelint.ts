import { useEffect, useState } from "react";
import { useDocumentStore, useDocumentStoreApi } from "../store/DocumentContext";
import { createAnalysisSession, type AnalysisState, type LiveSnapshot } from "./analysisSession";

interface PublishedAnalysis extends LiveSnapshot {
  state: AnalysisState;
}

export function useScorelint(enabled: boolean, configJson: string | undefined) {
  const store = useDocumentStoreApi();
  const score = useDocumentStore((state) => state.workingScore ?? state.score);
  const documentGeneration = useDocumentStore((state) => state.documentGeneration);
  const [published, setPublished] = useState<PublishedAnalysis>();

  useEffect(() => {
    if (!enabled || configJson === undefined) return;
    const session = createAnalysisSession((snapshot, state) => setPublished({ ...snapshot, state }));
    const update = (state: ReturnType<typeof store.getState>) =>
      session.update({
        score: state.workingScore ?? state.score,
        documentGeneration: state.documentGeneration,
        configJson,
      });
    const unsubscribe = store.subscribe(update);
    update(store.getState());
    return () => {
      unsubscribe();
      session.dispose();
    };
  }, [enabled, store, configJson]);

  const state: AnalysisState =
    enabled &&
    published?.score === score &&
    published.documentGeneration === documentGeneration &&
    published.configJson === configJson
      ? published.state
      : { kind: enabled && score ? "pending" : "idle" };
  const isCurrent = () => {
    const latest = store.getState();
    return (latest.workingScore ?? latest.score) === score && latest.documentGeneration === documentGeneration;
  };
  return { score, documentGeneration, state, isCurrent };
}
