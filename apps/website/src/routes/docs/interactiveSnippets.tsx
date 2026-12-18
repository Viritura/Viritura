import { lazy, Suspense, type ComponentType } from "react";
import { TooltipPrimitives } from "@viritura/ui";

export interface DocSnippetProps {
  readonly id: string;
}

type DocSnippet = ComponentType;

const SNIPPETS: Readonly<Record<string, DocSnippet>> = {
  "editor.chord-diagram": lazy(() => import("./snippets/ChordDiagramSnippet")),
  "editor.chord-symbol-entry": lazy(() => import("./snippets/ChordSymbolEntrySnippet")),
  "editor.harp-pedals": lazy(() => import("./snippets/HarpPedalSnippet")),
  "editor.percussion-palette": lazy(() => import("./snippets/PercussionPaletteSnippet")),
  "editor.string-tuning": lazy(() => import("./snippets/StringTuningSnippet")),
  "editor.tempo-inspector": lazy(() => import("./snippets/TempoInspectorSnippet")),
};

export function DocSnippetHost({ id }: DocSnippetProps) {
  const Snippet = SNIPPETS[id];
  if (!Snippet) {
    return (
      <div className="docs-embed-error" role="alert">
        Interactive example <code>{id}</code> is not available.
      </div>
    );
  }

  return (
    <Suspense fallback={<div className="docs-embed-loading">Loading interactive example…</div>}>
      <TooltipPrimitives.Provider delayDuration={400} skipDelayDuration={100}>
        <Snippet />
      </TooltipPrimitives.Provider>
    </Suspense>
  );
}
