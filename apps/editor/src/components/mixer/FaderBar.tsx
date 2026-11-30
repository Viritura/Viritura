import { useCallback, useRef, type CSSProperties, type ReactNode } from "react";
import { withTooltip } from "@viritura/ui";
import {
  MIXER_DB_STEP,
  MIXER_MAX_DB,
  MIXER_MIN_DB,
  dbToGain,
  formatGainDb,
  gainToDb,
  gainToFaderPercent,
} from "../../store/mixerGain";
import styles from "../MixerPanel.module.css";

interface FaderBarProps {
  value: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  className?: string;
  children?: ReactNode;
}

export function FaderBar({ value, onChange, ariaLabel, className, children }: FaderBarProps) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const percent = gainToFaderPercent(value);
  const style = { "--fill": `${percent}%` } as CSSProperties;

  const valueFromClientX = useCallback(
    (clientX: number): number => {
      const element = ref.current;
      if (!element) return value;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0) return value;
      const fraction = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const rawDb = MIXER_MIN_DB + fraction * (MIXER_MAX_DB - MIXER_MIN_DB);
      const snappedDb = Math.round(rawDb / MIXER_DB_STEP) * MIXER_DB_STEP;
      return dbToGain(snappedDb);
    },
    [value],
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      dragging.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      onChange(valueFromClientX(event.clientX));
    },
    [onChange, valueFromClientX],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (dragging.current) onChange(valueFromClientX(event.clientX));
    },
    [onChange, valueFromClientX],
  );

  const handlePointerUp = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      let nextDb = Math.round(gainToDb(value) / MIXER_DB_STEP) * MIXER_DB_STEP;
      switch (event.key) {
        case "ArrowLeft":
        case "ArrowDown":
          nextDb -= MIXER_DB_STEP;
          break;
        case "ArrowRight":
        case "ArrowUp":
          nextDb += MIXER_DB_STEP;
          break;
        case "PageDown":
          nextDb -= MIXER_DB_STEP * 10;
          break;
        case "PageUp":
          nextDb += MIXER_DB_STEP * 10;
          break;
        case "Home":
          nextDb = MIXER_MIN_DB;
          break;
        case "End":
          nextDb = MIXER_MAX_DB;
          break;
        default:
          return;
      }
      event.preventDefault();
      onChange(dbToGain(nextDb));
    },
    [value, onChange],
  );

  return withTooltip(
    <div
      ref={ref}
      className={className ? `${styles.faderBar} ${className}` : styles.faderBar}
      style={style}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={MIXER_MIN_DB}
      aria-valuemax={MIXER_MAX_DB}
      aria-valuenow={gainToDb(value)}
      aria-valuetext={formatGainDb(value)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
    >
      <div className={styles.faderFill} />
      {children !== undefined ? (
        <div className={styles.faderLabel}>
          <span className={styles.faderName}>{children}</span>
          <span className={styles.readout}>{formatGainDb(value)}</span>
        </div>
      ) : null}
    </div>,
    `${ariaLabel}: ${formatGainDb(value)}`,
  );
}
