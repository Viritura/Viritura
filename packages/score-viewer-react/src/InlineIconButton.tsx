import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

// This package is a standalone embed, so it cannot depend on @viritura/ui's
// Tooltip. The hint mirrors it: shown on mouse hover and keyboard focus,
// dismissed by Escape, and opened above the button because the controls float
// near the bottom of a clipped viewport.
const WRAPPER_STYLE: CSSProperties = { position: "relative", display: "inline-flex" };
const HINT_STYLE: CSSProperties = {
  position: "absolute",
  bottom: "calc(100% + 6px)",
  left: "50%",
  transform: "translateX(-50%)",
  zIndex: 1,
  padding: "3px 6px",
  borderRadius: 4,
  background: "rgba(17, 24, 39, 0.96)",
  color: "rgba(255, 255, 255, 0.94)",
  fontSize: 11,
  lineHeight: "14px",
  whiteSpace: "nowrap",
  pointerEvents: "none",
};

function inlineIconButtonStyle(active: boolean, disabled: boolean): CSSProperties {
  return {
    width: 28,
    height: 28,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    border: active ? "1px solid rgba(255, 255, 255, 0.4)" : "1px solid rgba(255, 255, 255, 0.12)",
    borderRadius: 6,
    background: active ? "rgba(255, 255, 255, 0.22)" : "rgba(255, 255, 255, 0.08)",
    color: disabled ? "rgba(255, 255, 255, 0.38)" : "rgba(255, 255, 255, 0.94)",
    cursor: disabled ? "default" : "pointer",
    padding: 0,
  };
}

export interface InlineIconButtonProps {
  readonly title: string;
  readonly active?: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}

export function InlineIconButton({
  title,
  active = false,
  disabled = false,
  onClick,
  children,
}: InlineIconButtonProps) {
  const [hint, setHint] = useState(false);
  // Hover listeners sit on the wrapper because disabled buttons receive no pointer events.
  const showForMouse = (event: PointerEvent) => {
    if (event.pointerType === "mouse") setHint(true);
  };
  const hide = () => setHint(false);
  return (
    <span
      style={WRAPPER_STYLE}
      onPointerEnter={showForMouse}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(event) => setHint(event.target.matches(":focus-visible"))}
      onBlur={hide}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === "Escape") hide();
      }}
    >
      <button
        type="button"
        aria-label={title}
        aria-pressed={active}
        disabled={disabled}
        onClick={onClick}
        style={inlineIconButtonStyle(active, disabled)}
      >
        {children}
      </button>
      {hint && (
        <span aria-hidden="true" style={HINT_STYLE}>
          {title}
        </span>
      )}
    </span>
  );
}
