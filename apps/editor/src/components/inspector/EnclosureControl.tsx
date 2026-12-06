import type { BracketEnclosureSymbol } from "@viritura/core";
import { GlyphButtonGroup } from "@viritura/ui";
import { labelStyle } from "./types";

interface EnclosureControlProps {
  value: BracketEnclosureSymbol | undefined;
  onChange: (symbol: BracketEnclosureSymbol | undefined) => void;
  kind: "note" | "rest";
}

export function EnclosureControl({ value, onChange, kind }: EnclosureControlProps) {
  const glyph = String.fromCodePoint(kind === "note" ? 0xe0a2 : 0xe4e3);
  return (
    <div style={labelStyle}>
      <span>Enclosure</span>
      <GlyphButtonGroup<"none" | BracketEnclosureSymbol>
        ariaLabel={kind === "note" ? "Note enclosure" : "Rest enclosure"}
        options={[
          { value: "none", glyph, label: "None" },
          {
            value: "parentheses",
            glyph: `${String.fromCodePoint(0xe0f5)}${glyph}${String.fromCodePoint(0xe0f6)}`,
            label: "Parentheses",
          },
          {
            value: "brackets",
            glyph: `${String.fromCodePoint(0xe26c)}${glyph}${String.fromCodePoint(0xe26d)}`,
            label: "Brackets",
          },
        ]}
        value={value ?? "none"}
        onChange={(symbol) => onChange(symbol === "none" ? undefined : symbol)}
      />
    </div>
  );
}
