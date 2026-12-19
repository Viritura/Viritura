import type { UseDiffEngineResult } from "../../hooks/useDiffEngine";
import styles from "./NotationComparison.module.css";

type ComparisonEngine = Pick<
  UseDiffEngineResult,
  | "wasmReady"
  | "layoutError"
  | "isViewportDragging"
  | "originalDl"
  | "modifiedDl"
  | "leftContainerRef"
  | "rightContainerRef"
  | "leftCanvasRef"
  | "rightCanvasRef"
>;

export function NotationComparison({
  engine: {
    wasmReady,
    layoutError,
    isViewportDragging,
    originalDl,
    modifiedDl,
    leftContainerRef,
    rightContainerRef,
    leftCanvasRef,
    rightCanvasRef,
  },
}: {
  engine: ComparisonEngine;
}) {
  const placeholder = layoutError ?? (wasmReady ? "No score to render" : "Loading score preview");
  return (
    <div className={styles.root} data-dragging={isViewportDragging}>
      <div className={styles.pane} ref={leftContainerRef} role="group" aria-label="Before score">
        {originalDl ? (
          <canvas ref={leftCanvasRef} />
        ) : (
          <div className={styles.placeholder} role="status">
            {placeholder}
          </div>
        )}
        <div className={styles.label} data-side="before">
          Before
        </div>
      </div>
      <div className={styles.divider} aria-hidden="true" />
      <div className={styles.pane} ref={rightContainerRef} role="group" aria-label="After score">
        {modifiedDl ? (
          <canvas ref={rightCanvasRef} />
        ) : (
          <div className={styles.placeholder} role="status">
            {placeholder}
          </div>
        )}
        <div className={styles.label} data-side="after">
          After
        </div>
      </div>
    </div>
  );
}
