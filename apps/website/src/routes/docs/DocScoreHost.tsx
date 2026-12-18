import { lazy, Suspense, useEffect, useRef, useState } from "react";
import "./docScore.css";

const DocScoreSample = lazy(() => import("./DocScoreSample"));

/** Start engraving a little before the figure scrolls into view. */
const PRELOAD_MARGIN = "600px 0px";

/**
 * Mount point for a `:::score` figure. Defers the engine and the sample until
 * the figure approaches the viewport, so pages without visible samples never
 * download the WASM engine.
 */
export function DocScoreHost({ src, score }: { readonly src: string; readonly score?: string }) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || visible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
      },
      { rootMargin: PRELOAD_MARGIN },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [visible]);

  const placeholder = <div className="docs-score-placeholder">Engraving example</div>;
  if (!visible) return <div ref={sentinelRef}>{placeholder}</div>;
  return (
    <Suspense fallback={placeholder}>
      <DocScoreSample src={src} score={score} />
    </Suspense>
  );
}
