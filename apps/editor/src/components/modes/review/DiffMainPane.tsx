import type { CSSProperties } from "react";
import { DiffEditor } from "@viritura/monaco-react";
import { SnippetEditor } from "../../DiffTreeView";
import type { UseDiffEngineResult } from "../../../hooks/useDiffEngine";
import { NotationComparison } from "../../scoreComparison";
import { splitterStyle } from "./styles";

const DIFF_ROOT_STYLE: CSSProperties = { display: "flex", flexDirection: "column", height: "100%", overflow: "hidden" };
const DIFF_CONTENT_STYLE: CSSProperties = {
  display: "flex",
  flex: 1,
  flexDirection: "column",
  minHeight: 0,
  overflow: "hidden",
};
const OVERSIZED_NOTICE_STYLE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 8,
  height: "100%",
  padding: 24,
  textAlign: "center",
  color: "var(--text-muted)",
};
const OVERSIZED_TITLE_STYLE: CSSProperties = { fontWeight: 600, color: "var(--text)" };
function topPaneStyle(splitPercent: number): CSSProperties {
  return { height: `${splitPercent}%`, overflow: "hidden", borderBottom: "1px solid var(--border)" };
}

export function DiffMainPane({ engine }: { engine: UseDiffEngineResult }) {
  const {
    splitPercent,
    diffMode,
    selectedDiffNode,
    originalText,
    modifiedText,
    viewMode,
    showSource,
    handleBeforeMount,
    handleEditorMount,
    handleSplitterMouseDown,
    oversized,
  } = engine;
  if (oversized) {
    return (
      <div id="diff-main-container" style={DIFF_ROOT_STYLE}>
        <div style={OVERSIZED_NOTICE_STYLE}>
          <span style={OVERSIZED_TITLE_STYLE}>Score too large to diff</span>
          <span>
            This score exceeds the size the Review view can compare without exhausting memory. Editing and playback are
            unaffected — visual diffing is disabled for documents this large.
          </span>
        </div>
      </div>
    );
  }
  return (
    <div id="diff-main-container" style={DIFF_ROOT_STYLE}>
      <div id="diff-content-container" style={DIFF_CONTENT_STYLE}>
        {showSource && (
          <>
            <div style={topPaneStyle(splitPercent)}>
              {diffMode === "snippets" ? (
                <SnippetEditor node={selectedDiffNode} />
              ) : (
                <DiffEditor
                  original={originalText}
                  modified={modifiedText}
                  language="json"
                  theme="vs-light"
                  beforeMount={handleBeforeMount}
                  onMount={handleEditorMount}
                  options={{
                    readOnly: true,
                    renderSideBySide: viewMode === "side",
                    minimap: { enabled: false },
                    fontSize: 13,
                    lineNumbers: "on",
                    wordWrap: "on",
                    scrollBeyondLastLine: false,
                    automaticLayout: true,
                    renderIndicators: true,
                    renderMarginRevertIcon: false,
                    originalEditable: false,
                  }}
                />
              )}
            </div>
            <div
              onMouseDown={handleSplitterMouseDown}
              role="separator"
              aria-label="Resize source and score comparison"
              aria-orientation="horizontal"
              style={splitterStyle}
            />
          </>
        )}
        <NotationComparison engine={engine} />
      </div>
    </div>
  );
}
