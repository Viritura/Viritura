import { useEffect, useRef, useState } from "react";
import { renderScoreSample } from "./renderScoreSample";

type SampleState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly url: string; readonly width: number; readonly height: number }
  | { readonly kind: "error" };

/**
 * Read-only engraving of a `:::score` sample. The surrounding figure caption is
 * the text alternative, so the image itself is presentational.
 */
export default function DocScoreSample({ src, score }: { readonly src: string; readonly score?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<SampleState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    const width = hostRef.current?.clientWidth ?? 0;
    renderScoreSample(src, score, width).then(
      (image) => {
        if (cancelled) return;
        url = URL.createObjectURL(new Blob([image.svg], { type: "image/svg+xml" }));
        setState({ kind: "ready", url, width: image.width, height: image.height });
      },
      (error: unknown) => {
        if (cancelled) return;
        console.error(`Docs score sample "${src}" failed to render`, error);
        setState({ kind: "error" });
      },
    );
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, score]);

  return (
    <div ref={hostRef} className="docs-score-render" aria-busy={state.kind === "loading"}>
      {state.kind === "ready" && (
        <img src={state.url} width={state.width} height={state.height} alt="" decoding="async" />
      )}
      {state.kind === "loading" && <div className="docs-score-placeholder">Engraving example</div>}
      {state.kind === "error" && (
        <p className="docs-score-error" role="status">
          This example could not be rendered. The caption describes what it shows.
        </p>
      )}
    </div>
  );
}
