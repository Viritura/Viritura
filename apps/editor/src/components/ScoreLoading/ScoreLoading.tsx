import { Music2 } from "lucide-react";
import type { CSSProperties } from "react";
import styles from "./ScoreLoading.module.css";

export function ScoreLoading({ label, style }: { label: string; style?: CSSProperties }) {
  return (
    <div className={styles.overlay} style={style}>
      <div className={styles.content} aria-busy="true">
        <div className={styles.staff} aria-hidden="true">
          <Music2 className={styles.note} size={36} />
          <span className={styles.sweep} />
        </div>
        <h2 className={styles.title}>Preparing your score</h2>
        <p role="status" aria-live="polite" className={styles.status}>
          {label}
        </p>
        <p className={styles.hint}>Large scores can take a moment. Your score will appear when it is ready.</p>
      </div>
    </div>
  );
}
