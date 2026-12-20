import type { UseDiffEngineResult } from "../../hooks/useDiffEngine";
import styles from "./NotationComparison.module.css";

type ComparisonEngine = Pick<
  UseDiffEngineResult,
  | "wasmReady"
  | "layoutError"
  | "layoutPending"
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
    layoutPending,
    isViewportDragging,
    originalDl,
    modifiedDl,
    leftContainerRef,
    rightContainerRef,
    leftCanvasRef,
    rightCanvasRef,
  },
  layout = "side",
}: {
  engine: ComparisonEngine;
  /** Side-by-side columns, or Before above After sharing the full width. */
  layout?: "side" | "stacked";
}) {
  const placeholder = layoutError ?? (layoutPending || !wasmReady ? "Loading score preview" : "No score to render");
  return (
    <div className={styles.root} data-dragging={isViewportDragging} data-layout={layout}>
      <div className={styles.column} role="group" aria-label="Before score">
        <div className={styles.label} data-side="before">
          Before
        </div>
        <div className={styles.pane} ref={leftContainerRef}>
          {originalDl ? (
            <canvas ref={leftCanvasRef} />
          ) : (
            <div className={styles.placeholder} role="status">
              {placeholder}
            </div>
          )}
        </div>
      </div>
      <div className={styles.divider} aria-hidden="true" />
      <div className={styles.column} role="group" aria-label="After score">
        <div className={styles.label} data-side="after">
          After
        </div>
        <div className={styles.pane} ref={rightContainerRef}>
          {modifiedDl ? (
            <canvas ref={rightCanvasRef} />
          ) : (
            <div className={styles.placeholder} role="status">
              {placeholder}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
