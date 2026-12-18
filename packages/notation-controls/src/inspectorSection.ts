import type { CSSProperties } from "react";

// Inspector sections sit inside a Panel glass surface, so they are flat groups
// separated by a hairline divider with uppercase mini-labels, not raised cards.

export const sectionStyle: CSSProperties = {
  margin: 0,
  padding: "8px 0 4px",
  border: "none",
  borderRadius: 0,
  background: "transparent",
  boxShadow: "none",
  display: "flex",
  flexDirection: "column",
  gap: "0.5rem",
  flexShrink: 0,
  minInlineSize: 0,
};

export const legendStyle: CSSProperties = {
  fontSize: "0.7rem",
  color: "var(--text-muted)",
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  padding: 0,
  marginBottom: "4px",
  float: "left" as const,
  width: "100%",
};

export const labelStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "0.25rem",
  fontSize: "0.75rem",
  color: "var(--text)",
};
