import type { KeyboardEvent, PointerEvent } from "react";

interface WipeDividerProps {
  /** Divider position as a percentage of the screen width; the printed page shows to its left. */
  split: number;
  /** Divider position in whole CSS pixels, matching the wipe edge. */
  left: number;
  onSplit: (split: number) => void;
}

const KEY_STEPS: Record<string, (split: number) => number> = {
  ArrowLeft: (split) => split - 5,
  ArrowDown: (split) => split - 5,
  ArrowRight: (split) => split + 5,
  ArrowUp: (split) => split + 5,
  PageDown: (split) => split - 20,
  PageUp: (split) => split + 20,
  Home: () => 0,
  End: () => 100,
};

const clamp = (split: number) => Math.min(100, Math.max(0, Math.round(split)));

export function WipeDivider({ split, left, onSplit }: WipeDividerProps) {
  const dragTo = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.parentElement!.getBoundingClientRect();
    onSplit(clamp(((event.clientX - bounds.left) / bounds.width) * 100));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = KEY_STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    onSplit(clamp(step(split)));
  };

  return (
    <div
      className="responsive-notation-divider"
      role="slider"
      tabIndex={0}
      aria-label="Compare printed page and reflowed part"
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={split}
      aria-valuetext={`${split}% printed page, ${100 - split}% reflowed`}
      style={{ left }}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        dragTo(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) dragTo(event);
      }}
    >
      <span className="responsive-notation-handle" aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false">
          <path d="M9 6 3 12l6 6M15 6l6 6-6 6" />
        </svg>
      </span>
    </div>
  );
}
