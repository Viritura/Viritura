import { describe, expect, it } from "vitest";
import { parseMnx } from "@viritura/format";
import { convertMusicXmlToMnx } from "../convert/convertMusicXmlToMnx";
import type { MnxEvent, MnxSequenceContent } from "../types";

function standardTuning(octaveShift = 0) {
  return ["E2", "A2", "D3", "G3", "B3", "E4"]
    .map(
      ([step, octave], index) =>
        `<staff-tuning line="${index + 1}"><tuning-step>${step}</tuning-step>` +
        `<tuning-octave>${Number(octave) + octaveShift}</tuning-octave></staff-tuning>`,
    )
    .join("");
}

const TAB_STRINGS_TOP_FIRST = [
  { step: "E", octave: 4 },
  { step: "B", octave: 3 },
  { step: "G", octave: 3 },
  { step: "D", octave: 3 },
  { step: "A", octave: 2 },
  { step: "E", octave: 2 },
].map((pitch) => ({ pitch }));

function note(
  pitch: string,
  options: { chord?: boolean; staff?: number; voice?: number; tab?: [number, number] } = {},
) {
  const [step, octave] = pitch;
  return (
    `<note>${options.chord ? "<chord/>" : ""}<pitch><step>${step}</step><octave>${octave}</octave></pitch>` +
    `<duration>1</duration><voice>${options.voice ?? 1}</voice><type>quarter</type>` +
    (options.staff ? `<staff>${options.staff}</staff>` : "") +
    (options.tab
      ? `<notations><technical><string>${options.tab[0]}</string><fret>${options.tab[1]}</fret></technical></notations>`
      : "") +
    `</note>`
  );
}

function rest(options: { staff?: number; voice?: number } = {}) {
  return (
    `<note><rest/><duration>2</duration><voice>${options.voice ?? 1}</voice><type>half</type>` +
    (options.staff ? `<staff>${options.staff}</staff>` : "") +
    `</note>`
  );
}

function score(measureBody: string): string {
  return `<?xml version="1.0"?>
  <score-partwise version="4.0">
    <part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list>
    <part id="P1"><measure number="1">${measureBody}</measure></part>
  </score-partwise>`;
}

function notes(content: MnxSequenceContent[]) {
  return content.flatMap((event) => (event as MnxEvent).notes ?? []).map(({ pitch, tab }) => ({ pitch, tab }));
}

describe("convertMusicXmlToMnx — tablature", () => {
  it("moves a TAB staff's strings and frets onto the notation it repeats", () => {
    const mnx = convertMusicXmlToMnx(
      score(
        `<attributes><divisions>1</divisions><staves>2</staves>` +
          `<clef number="1"><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef>` +
          `<clef number="2"><sign>TAB</sign></clef>` +
          `<staff-details number="2"><staff-lines>6</staff-lines>${standardTuning()}</staff-details></attributes>` +
          note("C3", { staff: 1 }) +
          note("E3", { staff: 1 }) +
          note("G3", { staff: 1, chord: true }) +
          rest({ staff: 1 }) +
          `<backup><duration>4</duration></backup>` +
          note("C3", { staff: 2, voice: 5, tab: [5, 3] }) +
          note("E3", { staff: 2, voice: 5, tab: [4, 2] }) +
          note("G3", { staff: 2, voice: 5, tab: [3, 0], chord: true }) +
          rest({ staff: 2, voice: 5 }),
      ),
    );

    const part = mnx.parts[0]!;
    const measure = part.measures[0]!;
    expect(part.staves).toBeUndefined();
    expect(measure.clefs).toEqual([{ clef: { sign: "G", staffPosition: -2, octave: -1 }, staff: 1 }]);
    expect(measure.stringConfigs).toEqual([{ config: { strings: TAB_STRINGS_TOP_FIRST } }]);
    expect(measure.sequences).toHaveLength(1);
    expect(notes(measure.sequences![0]!.content)).toEqual([
      { pitch: { step: "C", octave: 3 }, tab: { string: 5, fret: 3 } },
      { pitch: { step: "E", octave: 3 }, tab: { string: 4, fret: 2 } },
      { pitch: { step: "G", octave: 3 }, tab: { string: 3, fret: 0 } },
    ]);
    expect(() => parseMnx(mnx)).not.toThrow();
  });

  it("folds a TAB staff above the notation, with tab for some notes, into sounding pitch", () => {
    const mnx = convertMusicXmlToMnx(
      score(
        `<attributes><divisions>1</divisions><staves>2</staves>` +
          `<clef number="1"><sign>TAB</sign></clef><clef number="2"><sign>G</sign><line>2</line></clef>` +
          `<staff-details number="1"><staff-lines>6</staff-lines>${standardTuning(1)}</staff-details>` +
          `<transpose><diatonic>0</diatonic><chromatic>0</chromatic><octave-change>-1</octave-change></transpose>` +
          `</attributes>` +
          rest({ staff: 1 }) +
          note("A4", { staff: 1, tab: [4, 7] }) +
          note("A5", { staff: 1, tab: [1, 5] }) +
          `<backup><duration>4</duration></backup>` +
          note("C4", { staff: 2, voice: 5 }) +
          note("E4", { staff: 2, voice: 5 }) +
          note("A4", { staff: 2, voice: 5 }) +
          note("A5", { staff: 2, voice: 5 }),
      ),
    );

    const part = mnx.parts[0]!;
    const measure = part.measures[0]!;
    expect(part.staves).toBeUndefined();
    expect(measure.clefs).toEqual([{ clef: { sign: "G", staffPosition: -2 }, staff: 1 }]);
    expect(measure.stringConfigs).toEqual([{ config: { strings: TAB_STRINGS_TOP_FIRST } }]);
    expect(measure.sequences).toHaveLength(1);
    expect(measure.sequences![0]!.directionHint).toBeUndefined();
    expect(notes(measure.sequences![0]!.content)).toEqual([
      { pitch: { step: "C", octave: 3 }, tab: undefined },
      { pitch: { step: "E", octave: 3 }, tab: undefined },
      { pitch: { step: "A", octave: 3 }, tab: { string: 4, fret: 7 } },
      { pitch: { step: "A", octave: 4 }, tab: { string: 1, fret: 5 } },
    ]);
  });

  it("keeps the strings and frets of a part whose only staff is TAB", () => {
    const mnx = convertMusicXmlToMnx(
      score(
        `<attributes><divisions>1</divisions><clef><sign>TAB</sign></clef>` +
          `<staff-details><staff-lines>6</staff-lines>${standardTuning()}</staff-details></attributes>` +
          note("C3", { tab: [5, 3] }) +
          note("E4", { tab: [2, 5] }) +
          rest(),
      ),
    );

    const measure = mnx.parts[0]!.measures[0]!;
    expect(measure.stringConfigs).toEqual([{ config: { strings: TAB_STRINGS_TOP_FIRST } }]);
    expect(notes(measure.sequences![0]!.content)).toEqual([
      { pitch: { step: "C", octave: 3 }, tab: { string: 5, fret: 3 } },
      { pitch: { step: "E", octave: 4 }, tab: { string: 2, fret: 5 } },
    ]);
  });

  it("leaves string indications on notation without a TAB staff alone", () => {
    const mnx = convertMusicXmlToMnx(
      score(
        `<attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes>` +
          note("A4", { tab: [4, 7] }) +
          note("B4") +
          rest(),
      ),
    );

    const measure = mnx.parts[0]!.measures[0]!;
    expect(measure.stringConfigs).toBeUndefined();
    expect(notes(measure.sequences![0]!.content).map(({ tab }) => tab)).toEqual([undefined, undefined]);
  });
});
