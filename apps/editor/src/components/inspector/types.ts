import type { CSSProperties } from "react";
import type { Score } from "@viritura/core";
import { sectionStyle } from "@viritura/notation-controls";
import type { NotationSelectionTarget } from "../../commands/notationInspectorCommands";
import type { InspectorSection } from "./notationInspectorMeta";

export { labelStyle, legendStyle, sectionStyle } from "@viritura/notation-controls";

/** Common props shared by all inspector section sub-components. */
export interface InspectorSectionProps {
  score: Score | null;
  target: NotationSelectionTarget | null;
  updateScore: (score: Score) => void;
  focusedSection: InspectorSection | null;
  sectionRef: React.RefObject<HTMLFieldSetElement | null>;
}

// Focused-section indicator — subtle left accent stripe + soft tint.
const focusedSectionStyle: CSSProperties = {
  borderLeft: "2px solid rgba(var(--accent-rgb, 33, 94, 78), 0.7)",
  paddingLeft: "10px",
  marginLeft: "-12px",
  background:
    "linear-gradient(90deg, rgba(var(--accent-rgb, 33, 94, 78), 0.07) 0%, rgba(var(--accent-rgb, 33, 94, 78), 0) 60%)",
};

/** Build a fieldset style by merging the base section style with the
 *  focused-section accent when this section is the focused one. Used
 *  by every inspector section to keep the call-site free of object
 *  literals (banned by the no-inline-styles rule). */
export function mergeFocusedSectionStyle(section: string, focusedSection: string | null | undefined): CSSProperties {
  return focusedSection === section ? Object.assign({}, sectionStyle, focusedSectionStyle) : sectionStyle;
}

export const errorStyle: CSSProperties = {
  fontSize: "0.75rem",
  color: "var(--error)",
};
