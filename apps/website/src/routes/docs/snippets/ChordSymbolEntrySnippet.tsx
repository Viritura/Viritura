import { useRef, useState } from "react";
import { formatChordSymbolText, parseChordSymbolText, resolveChordSymbol, type ChordSymbol } from "@viritura/core";
import { ChordSymbolEntryPopover } from "@viritura/notation-controls";
import { Button, type TextPopoverNavigationCommand } from "@viritura/ui";

const BEATS_PER_BAR = 4;
const BARS = 2;
const SLOTS = BEATS_PER_BAR * BARS;
const SAMPLE: readonly string[] = ["Cmaj7", "", "Am7", "", "Dm7", "", "G7b9", ""];

function parse(text: string): ChordSymbol | null {
  return text.trim() ? parseChordSymbolText(text, { fraction: [0, 1] }) : null;
}

function displayed(text: string): string {
  const chord = parse(text);
  if (!chord) return "";
  return resolveChordSymbol(chord).status === "unsupported" ? text : formatChordSymbolText(chord);
}

function nextSlot(slot: number, command: TextPopoverNavigationCommand): number | null {
  const bar = Math.floor(slot / BEATS_PER_BAR);
  const target =
    command === "next" || command === "nextBeat"
      ? slot + 1
      : command === "previous" || command === "previousBeat"
        ? slot - 1
        : command === "nextMeasure"
          ? (bar + 1) * BEATS_PER_BAR
          : (bar - 1) * BEATS_PER_BAR;
  return target >= 0 && target < SLOTS ? target : null;
}

function popoverPosition(element: HTMLElement | undefined) {
  const rect = element?.getBoundingClientRect();
  return rect ? { x: rect.left + rect.width / 2, y: rect.bottom + 8 } : { x: 0, y: 0 };
}

export default function ChordSymbolEntrySnippet() {
  const [chords, setChords] = useState<readonly string[]>(SAMPLE);
  const [active, setActive] = useState<{ slot: number; position: { x: number; y: number } } | null>(null);
  const beats = useRef<HTMLElement[]>([]);

  function activate(slot: number) {
    setActive({ slot, position: popoverPosition(beats.current[slot]) });
  }

  function store(slot: number, value: string) {
    setChords((current) => current.map((text, index) => (index === slot ? value.trim() : text)));
  }

  return (
    <section className="docs-ui-example" aria-label="Chord symbol entry example">
      <ol className="docs-chord-beats" aria-label="Two bars of 4/4">
        {chords.map((text, slot) => (
          <li key={slot} data-downbeat={slot % BEATS_PER_BAR === 0 || undefined}>
            <button
              type="button"
              ref={(element) => {
                if (element) beats.current[slot] = element;
              }}
              aria-pressed={active?.slot === slot}
              aria-label={`Bar ${Math.floor(slot / BEATS_PER_BAR) + 1}, beat ${(slot % BEATS_PER_BAR) + 1}${text ? `: ${displayed(text)}` : ""}`}
              onClick={() => activate(slot)}
            >
              <span className="docs-chord-symbol">{displayed(text)}</span>
              <span className="docs-chord-beat" aria-hidden="true">
                {(slot % BEATS_PER_BAR) + 1}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setActive(null);
          setChords(SAMPLE);
        }}
      >
        Reset example
      </Button>
      <ChordSymbolEntryPopover
        key={active?.slot ?? "closed"}
        open={active !== null}
        onClose={() => setActive(null)}
        onSubmit={(value) => {
          if (active) store(active.slot, value);
        }}
        position={active?.position ?? { x: 0, y: 0 }}
        initialValue={active ? (chords[active.slot] ?? "") : ""}
        onNavigate={(value, command) => {
          if (!active) return false;
          if (value.trim()) store(active.slot, value);
          const next = nextSlot(active.slot, command);
          if (next === null) return false;
          activate(next);
          return true;
        }}
      />
    </section>
  );
}
