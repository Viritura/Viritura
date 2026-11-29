import { Music2 } from "lucide-react";
import { Dialog, DialogTitle } from "@viritura/ui";
import styles from "./ScoreLoading.module.css";

export function ScoreLoading({ label }: { label: string }) {
  return (
    <Dialog
      open
      onClose={() => {}}
      size="compact"
      dismissOnOutsideClick={false}
      onEscapeKeyDown={(event) => event.preventDefault()}
    >
      <div className={styles.content} aria-busy="true">
        <div className={styles.staff} aria-hidden="true">
          <Music2 className={styles.note} size={36} />
          <span className={styles.sweep} />
        </div>
        <DialogTitle>Preparing your score</DialogTitle>
        <p role="status" aria-live="polite" className={styles.status}>
          {label}
        </p>
        <p className={styles.hint}>Large scores can take a moment. Your score will appear when it is ready.</p>
      </div>
    </Dialog>
  );
}
