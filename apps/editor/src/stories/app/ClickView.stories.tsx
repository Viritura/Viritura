import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { parseMnx } from "@viritura/format";
import { WorkspaceShell } from "@viritura/ui";
import rehearsals from "../../../../../mnx/fixtures/notation/rehearsal-marks.mnx?raw";
import { ClickView } from "../../click";
import { AppShell } from "../../components/AppShell";
import { ScoreCanvas, type ScoreCanvasHandle } from "../../components/ScoreCanvas";
import { DocumentProvider, useDocumentActions, useDocumentStore } from "../../store/DocumentContext";
import { useClickCanvasActive, useClickCanvasConfig } from "../../store/clickCanvasStore";
import { useReaderViewStore } from "../../readerView";
import { useStatusBarReveal } from "../../hooks/useStatusBarReveal";
import { useFullscreenFocus } from "../../fullscreen";

const ROOT_STYLE: CSSProperties = { height: "100vh", width: "100%", position: "relative" };

function ClickStoryContent() {
  const { loadScore } = useDocumentActions();
  const loaded = useDocumentStore((state) => state.score !== null);
  const canvasRef = useRef<ScoreCanvasHandle | null>(null);
  const config = useClickCanvasConfig();
  const readerView = useReaderViewStore((state) => state.settings);
  const [canvasZoom, setCanvasZoom] = useState(1);
  const statusVisible = useStatusBarReveal();
  const fullscreenFocus = useFullscreenFocus();
  const clickActive = useClickCanvasActive();

  useEffect(() => {
    loadScore(parseMnx(JSON.parse(rehearsals)), "click-session.mnx");
  }, [loadScore]);

  return (
    <AppShell fullBleed={fullscreenFocus || clickActive}>
      <WorkspaceShell
        style={ROOT_STYLE}
        statusVisible={statusVisible}
        statusBar={<ClickView mnx={rehearsals} canvasRef={canvasRef} canvasZoom={canvasZoom} />}
        canvas={() =>
          loaded && (
            <ScoreCanvas
              ref={canvasRef}
              keepLayoutBackendAlive
              viewMode={config.viewMode}
              readerView={readerView}
              layoutSafeArea={{ left: 12, top: 12, right: 12, bottom: 12 }}
              interactionMode="click"
              selectedScoreIndex={config.selectedScoreIndex}
              selectedPartIds={config.selectedPartIds}
              onClickMeasure={config.onSelectMeasure}
              pageSetupOverride={config.pageSetup}
              fitToView={config.fitToView}
              fitRequest={config.fitRequest}
              useWrittenOverride={config.useWritten}
              onViewportChange={({ zoom }) => setCanvasZoom(zoom)}
            />
          )
        }
      />
    </AppShell>
  );
}

function ClickViewStory() {
  return (
    <DocumentProvider>
      <ClickStoryContent />
    </DocumentProvider>
  );
}

const meta: Meta<typeof ClickViewStory> = {
  title: "App/Click",
  component: ClickViewStory,
  parameters: { layout: "fullscreen" },
};

export default meta;
type Story = StoryObj<typeof ClickViewStory>;

export const ScoreAndFloatingTransport: Story = {
  parameters: {
    docs: {
      description: {
        story:
          "Click controls sits beside session tempo. After stopping a take, Previous returns to its starting bar without playing; Start gives a fresh countoff. Hover or tap near the bottom to reveal score settings and the fullscreen toggle. Choose Responsive from View mode to set reader columns, screen turns, or seamless vertical scroll.",
      },
    },
  },
};
