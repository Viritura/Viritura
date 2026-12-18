import {
  formatChordSymbolText,
  parseChordSymbolText,
  rewriteChordSymbolBase,
  type ChordQuality,
  type ChordSymbol,
  type Fretboard,
} from "@viritura/core";

/** Commit a displayed chord; `audition` is false for edits that do not change its sound. */
export type CommitChordSymbol = (next: ChordSymbol, audition?: boolean) => void;

/** Chord inspector edits, applied to the displayed chord and passed to `commit`. */
export function chordSymbolEdits(
  chord: ChordSymbol | null,
  sourcePartId: string | undefined,
  commit: CommitChordSymbol,
) {
  function mutateChord(mutate: (selected: ChordSymbol) => void) {
    if (!chord) return;
    const changed = structuredClone(chord);
    mutate(changed);
    if (JSON.stringify(changed) === JSON.stringify(chord)) return;
    const next: ChordSymbol = { ...changed, rawText: undefined };
    next.rawText = formatChordSymbolText({ ...next, textOverride: undefined });
    commit(next);
  }

  function setBase(base: Partial<Pick<ChordSymbol, "quality" | "extension">>) {
    if (!chord) return;
    const next = rewriteChordSymbolBase(chord, base);
    if (next !== chord) commit(next);
  }

  return {
    setText: (text: string) => {
      if (chord && text.trim())
        commit({
          ...parseChordSymbolText(text, chord.position),
          ...(chord.textOverride !== undefined && { textOverride: chord.textOverride }),
          ...(chord.fretboards !== undefined && { fretboards: chord.fretboards }),
          ...(chord.hide !== undefined && { hide: chord.hide }),
        });
    },
    setRootStep: (step: string) =>
      mutateChord((selected) => {
        selected.root = { ...selected.root, step };
      }),
    setRootAlter: (alter: number | undefined) =>
      mutateChord((selected) => {
        if (selected.root) selected.root.alter = alter;
      }),
    setQuality: (quality: ChordQuality) => setBase({ quality }),
    setKindText: (kindText: string) =>
      mutateChord((selected) => {
        selected.kindText = kindText.trim() === "" ? undefined : kindText;
      }),
    setExtension: (extension: ChordSymbol["extension"]) => setBase({ extension }),
    setBassStep: (step: string | undefined) =>
      mutateChord((selected) => {
        selected.bass = step
          ? { step, ...(selected.bass?.alter !== undefined && { alter: selected.bass.alter }) }
          : undefined;
      }),
    setBassAlter: (alter: number | undefined) =>
      mutateChord((selected) => {
        if (selected.bass) selected.bass.alter = alter;
      }),
    setHidden: (hide: boolean) => {
      if (chord) commit({ ...chord, hide }, false);
    },
    setTextOverride: (text: string) => {
      if (chord) commit({ ...chord, textOverride: text.trim() === "" ? undefined : text });
    },
    setFretboard: (frame: Fretboard | undefined) => {
      if (!chord || !sourcePartId) return;
      const frames = (chord.fretboards ?? []).filter((candidate) => candidate.partId !== sourcePartId);
      if (frame) frames.push(frame);
      commit({ ...chord, fretboards: frames.length ? frames : undefined }, false);
    },
  };
}
