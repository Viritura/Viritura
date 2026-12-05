import { useEffect, useEffectEvent, useRef, useState } from "react";
import { MnxEditor, type OnValidate } from "@viritura/monaco-react";
import { Tabs } from "@viritura/ui";
import { ScoreViewer, type ScoreViewerScoreOption } from "@viritura/score-viewer-react";
import { SCORE_ENGINE_ASSET_BASE_URL } from "../../scoreEngineAssets";
import { PlaygroundExampleBrowser } from "./PlaygroundExampleBrowser";
import { PlaygroundScoreSelect } from "./PlaygroundScoreSelect";
import { playgroundDocuments } from "./playgroundDocuments";
import { findPlaygroundCatalogItem, loadPlaygroundCatalogItem } from "./playgroundCatalog";
import { exampleIdFromHash, hashForExampleId } from "./playgroundHash";
import { usePlaygroundDocument } from "./usePlaygroundDocument";
import "./mnxPlayground.css";

type MobilePane = "examples" | "editor" | "preview";

function useHashChange(onHashChange: () => void): void {
  const handleHashChange = useEffectEvent(onHashChange);
  useEffect(() => {
    const timeout = window.setTimeout(handleHashChange, 0);
    window.addEventListener("hashchange", handleHashChange);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("hashchange", handleHashChange);
    };
  }, []);
}

function scoreOptions(document: object): readonly ScoreViewerScoreOption[] {
  const scores = (document as { readonly scores?: readonly unknown[] }).scores;
  if (!Array.isArray(scores)) return [];
  return scores.map((score, index) => {
    const record = typeof score === "object" && score !== null ? (score as Record<string, unknown>) : {};
    const label = [record.name, record.label, record.title, record.id].find(
      (value): value is string => typeof value === "string" && value.trim().length > 0,
    );
    const displayLabel = label?.trim().replace(/([a-z])([A-Z])/g, "$1 $2");
    return { index, label: displayLabel ?? `Score ${index + 1}` };
  });
}

interface StatusMessagesProps {
  readonly hasError: boolean;
  readonly loadError: string | null;
  readonly markerCount: number | null;
  readonly status: string;
}

function StatusMessages({ hasError, loadError, markerCount, status }: StatusMessagesProps) {
  const diagnostics =
    markerCount !== null && markerCount > 0 ? ` (${markerCount} editor diagnostic${markerCount === 1 ? "" : "s"})` : "";
  return (
    <>
      <span
        className="vi-visually-hidden"
        aria-live="polite"
      >{`${hasError ? "Error: " : ""}${status}${diagnostics}`}</span>
      {loadError ? (
        <span className="mnx-playground__status-message" aria-live="polite" data-error="true">
          {loadError}
        </span>
      ) : null}
    </>
  );
}

export function MnxPlaygroundPage() {
  const [exampleId, setExampleId] = useState(playgroundDocuments[0]!.id);
  const [mobilePane, setMobilePane] = useState<MobilePane>("editor");
  const [scoreIndex, setScoreIndex] = useState(0);
  const [validation, setValidation] = useState<{ readonly source: string; readonly markerCount: number } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [previewLoadingLabel, setPreviewLoadingLabel] = useState<string | null>(null);
  const loadRequestRef = useRef(0);
  const pendingScoreIndexRef = useRef<number | null>(null);
  const previousDocumentRef = useRef<object | null>(null);
  const playground = usePlaygroundDocument(playgroundDocuments[0]!.source);
  const markerCount = validation?.source === playground.source ? validation.markerCount : null;
  const availableScores = scoreOptions(playground.renderedDocument);

  const replaceExampleHash = (id: string) => {
    const url = new URL(window.location.href);
    url.hash = hashForExampleId(id);
    window.history.replaceState(window.history.state, "", url);
  };

  const chooseExample = async (id: string, updateHash = true) => {
    const request = ++loadRequestRef.current;
    const example = findPlaygroundCatalogItem(id);
    if (updateHash) replaceExampleHash(example.id);
    setExampleId(example.id);
    setScoreIndex(0);
    setLoadError(null);
    pendingScoreIndexRef.current = null;
    previousDocumentRef.current = playground.renderedDocument;
    setPreviewLoadingLabel(`Loading ${example.title}...`);
    try {
      const source = await loadPlaygroundCatalogItem(example);
      if (request !== loadRequestRef.current) return;
      playground.setSource(source);
      setMobilePane("editor");
    } catch (error) {
      if (request !== loadRequestRef.current) return;
      setLoadError(error instanceof Error ? error.message : `Unable to load ${example.title}`);
      previousDocumentRef.current = null;
      setPreviewLoadingLabel(null);
    }
  };

  useHashChange(() => {
    const id = exampleIdFromHash(window.location.hash);
    if (window.location.hash !== hashForExampleId(id)) replaceExampleHash(id);
    if (id !== exampleId) void chooseExample(id, false);
  });

  const handleValidate: OnValidate = (markers, source) => setValidation({ source, markerCount: markers.length });
  const chooseScore = (nextScoreIndex: number) => {
    if (nextScoreIndex === scoreIndex) return;
    pendingScoreIndexRef.current = nextScoreIndex;
    previousDocumentRef.current = null;
    setPreviewLoadingLabel("Engraving layout...");
    window.setTimeout(() => setScoreIndex(nextScoreIndex), 16);
  };
  const handleScorePaint = () => {
    if (pendingScoreIndexRef.current !== null && pendingScoreIndexRef.current !== scoreIndex) return;
    if (previousDocumentRef.current !== null && previousDocumentRef.current === playground.renderedDocument) return;
    pendingScoreIndexRef.current = null;
    previousDocumentRef.current = null;
    setPreviewLoadingLabel(null);
  };

  return (
    <div className="mnx-playground">
      <StatusMessages
        hasError={playground.hasError}
        loadError={loadError}
        markerCount={markerCount}
        status={playground.status}
      />

      <div className="mnx-playground__mobile-tabs">
        <Tabs
          tabs={[
            { id: "examples", label: "Examples" },
            { id: "editor", label: "Editor" },
            { id: "preview", label: "Preview" },
          ]}
          activeTab={mobilePane}
          onTabChange={(id) => setMobilePane(id as MobilePane)}
        >
          <div className="mnx-playground__workspace">
            <PlaygroundExampleBrowser
              value={exampleId}
              onChange={(id) => void chooseExample(id)}
              mobileActive={mobilePane === "examples"}
            />
            <section
              className="mnx-playground__pane mnx-playground__editor"
              data-mobile-active={mobilePane === "editor"}
              aria-label="MNX JSON editor"
            >
              <div className="mnx-playground__editor-host">
                <MnxEditor
                  modelPath="file:///playground.mnx"
                  schemaUrl="/mnx-playground-schema.json"
                  value={playground.source}
                  onChange={(value) => playground.setSource(value ?? "")}
                  onValidate={handleValidate}
                  theme="vs-dark"
                  options={{
                    automaticLayout: true,
                    minimap: { enabled: false },
                    fontSize: 13,
                    tabSize: 2,
                    insertSpaces: true,
                    scrollBeyondLastLine: false,
                    wordWrap: "on",
                  }}
                />
              </div>
            </section>

            <section
              className="mnx-playground__pane mnx-playground__preview"
              data-mobile-active={mobilePane === "preview"}
              aria-label="Live score preview"
              aria-busy={previewLoadingLabel !== null}
            >
              {availableScores.length > 1 ? (
                <div
                  className="mnx-playground__preview-controls"
                  role="toolbar"
                  aria-label="MNX score and part controls"
                >
                  <PlaygroundScoreSelect
                    scoreIndex={scoreIndex}
                    onScoreIndexChange={chooseScore}
                    scoreOptions={availableScores}
                  />
                </div>
              ) : null}
              {previewLoadingLabel ? (
                <div className="mnx-playground__layout-loading" role="status" aria-live="polite">
                  <span className="mnx-playground__layout-loading-message">
                    <span className="mnx-playground__layout-spinner" aria-hidden="true" />
                    <span>{previewLoadingLabel}</span>
                  </span>
                </div>
              ) : null}
              <ScoreViewer
                assetBaseUrl={SCORE_ENGINE_ASSET_BASE_URL}
                mnx={playground.renderedDocument}
                scoreIndex={scoreIndex}
                onScoreIndexChange={setScoreIndex}
                scoreOptions={availableScores}
                spatium={8}
                viewMode="horizon"
                contentAlign="center"
                controls={false}
                defaultFitMode="width"
                minZoom={0.05}
                maxZoom={1}
                className="mnx-playground__score-viewer"
                viewportClassName="mnx-playground__score-viewport"
                scoreClassName="mnx-score-surface"
                pageBackground="transparent"
                onPaint={handleScorePaint}
                onError={(error) => {
                  pendingScoreIndexRef.current = null;
                  previousDocumentRef.current = null;
                  setPreviewLoadingLabel(null);
                  playground.rejectCandidate(error);
                }}
              />
              {playground.candidateDocument ? (
                <div className="mnx-playground__candidate" aria-hidden="true">
                  <ScoreViewer
                    assetBaseUrl={SCORE_ENGINE_ASSET_BASE_URL}
                    mnx={playground.candidateDocument}
                    scoreIndex={scoreIndex}
                    spatium={8}
                    viewMode="horizon"
                    contentAlign="center"
                    controls={false}
                    minZoom={0.05}
                    maxZoom={1}
                    className="mnx-playground__score-viewer"
                    viewportClassName="mnx-playground__score-viewport"
                    scoreClassName="mnx-score-surface"
                    pageBackground="transparent"
                    onReady={playground.acceptCandidate}
                    onError={playground.rejectCandidate}
                  />
                </div>
              ) : null}
            </section>
          </div>
        </Tabs>
      </div>
    </div>
  );
}
