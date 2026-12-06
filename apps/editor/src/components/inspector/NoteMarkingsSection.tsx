import type { BracketEnclosure, BracketEnclosureSymbol } from "@viritura/core";
import { EnclosureControl } from "./EnclosureControl";
import { sectionStyle, legendStyle } from "./types";

export interface NoteMarkingsSectionProps {
  enclosure: BracketEnclosure | undefined;
  onEnclosureChange: (symbol: BracketEnclosureSymbol | undefined) => void;
}

export function NoteMarkingsSection({ enclosure, onEnclosureChange }: NoteMarkingsSectionProps) {
  return (
    <fieldset style={sectionStyle}>
      <legend style={legendStyle}>Note markings</legend>
      <EnclosureControl kind="note" value={enclosure?.symbol} onChange={onEnclosureChange} />
    </fieldset>
  );
}
