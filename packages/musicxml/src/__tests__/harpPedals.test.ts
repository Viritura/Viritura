import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import { DiagnosticCollector, type HarpPedalTuning, type NoteEvent, type Score } from "@viritura/core";
import { parseMnx } from "@viritura/format";
import { convertMusicXmlToMnx, convertScoreToMusicXml } from "../index";

const FLATS: HarpPedalTuning = { D: -1, C: -1, B: -1, E: -1, F: -1, G: -1, A: -1 };
const MIXED: HarpPedalTuning = { D: 0, C: 1, B: -1, E: -1, F: 1, G: 0, A: 0 };

function harpScore(): Score {
  const whole = (id: string): NoteEvent => ({
    type: "event",
    id,
    duration: { base: "whole" },
    notes: [{ id: `${id}-note`, pitch: { step: "C", octave: 4 } }],
  });
  return {
    mnx: { version: 1 },
    global: {
      measures: [
        { id: "m1", time: { count: 4, unit: 4 }, key: { fifths: 0 } },
        { id: "m2", time: { count: 4, unit: 4 } },
      ],
    },
    parts: [
      {
        id: "harp",
        name: "Harp",
        staves: 2,
        measures: [
          {
            sequences: [
              { staff: 1, content: [whole("a")] },
              { staff: 2, content: [whole("a2")] },
            ],
            harpPedals: [{ id: "first", position: { fraction: [0, 1] }, tuning: FLATS }],
          },
          {
            sequences: [
              { staff: 1, content: [whole("b")] },
              { staff: 2, content: [whole("b2")] },
            ],
            harpPedals: [{ id: "second", position: { fraction: [1, 2] }, tuning: MIXED, staff: 2, placement: "above" }],
          },
        ],
      },
    ],
  };
}

function pedalTuningXml(entries: [string, number][]): string {
  return entries
    .map(
      ([step, alter]) =>
        `<pedal-tuning><pedal-step>${step}</pedal-step><pedal-alter>${alter}</pedal-alter></pedal-tuning>`,
    )
    .join("");
}

function musicXml(diagrams: string[]): string {
  const measures = diagrams
    .map(
      (diagram, index) => `<measure number="${index + 1}">
        ${index === 0 ? "<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>" : ""}
        ${diagram ? `<direction placement="below"><direction-type><harp-pedals>${diagram}</harp-pedals></direction-type></direction>` : ""}
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      </measure>`,
    )
    .join("");
  return `<?xml version="1.0"?><score-partwise version="4.0">
    <part-list><score-part id="P1"><part-name>Harp</part-name></score-part></part-list>
    <part id="P1">${measures}</part></score-partwise>`;
}

describe("MusicXML harp pedals", () => {
  it("exports full diagrams in pedal order and round-trips them", () => {
    const xml = convertScoreToMusicXml(harpScore()).xml;
    const diagrams = Array.from(
      new DOMParser().parseFromString(xml, "application/xml").getElementsByTagName("harp-pedals"),
    );
    expect(diagrams).toHaveLength(2);
    expect(Array.from(diagrams[0]!.getElementsByTagName("pedal-step")).map((step) => step.textContent)).toEqual([
      "D",
      "C",
      "B",
      "E",
      "F",
      "G",
      "A",
    ]);

    const imported = parseMnx(convertMusicXmlToMnx(xml, { includeVendorExtensions: true }));
    const [first] = imported.parts[0]!.measures[0]!.harpPedals!;
    const [second] = imported.parts[0]!.measures[1]!.harpPedals!;
    expect(first).toMatchObject({ position: { fraction: [0, 1] }, tuning: FLATS, placement: "below" });
    expect(first!.display).toBeUndefined();
    expect(second).toMatchObject({ position: { fraction: [1, 2] }, tuning: MIXED, staff: 2, placement: "above" });
  });

  it("inherits unlisted pedals and never invents an unknown starting tuning", () => {
    const diagnostics = new DiagnosticCollector();
    const xml = musicXml([
      pedalTuningXml([["C", 1]]),
      pedalTuningXml(Object.entries(FLATS) as [string, number][]),
      pedalTuningXml([
        ["C", 0],
        ["F", 1],
      ]),
    ]);
    const imported = parseMnx(convertMusicXmlToMnx(xml, { includeVendorExtensions: true, diagnostics }));
    const measures = imported.parts[0]!.measures;

    expect(measures[0]!.harpPedals).toBeUndefined();
    expect(measures[0]!.expressions?.map((expression) => expression.text)).toEqual([[{ text: "C♯" }]]);
    expect(diagnostics.all().some((entry) => entry.code === "musicxml-harp-pedals")).toBe(true);
    expect(measures[1]!.harpPedals![0]!.tuning).toEqual(FLATS);
    expect(measures[2]!.harpPedals![0]).toMatchObject({
      tuning: { ...FLATS, C: 0, F: 1 },
      display: "changes",
    });
  });

  it("drops diagrams without vendor extensions", () => {
    const diagnostics = new DiagnosticCollector();
    const xml = convertScoreToMusicXml(harpScore()).xml;
    const imported = parseMnx(convertMusicXmlToMnx(xml, { diagnostics }));
    expect(imported.parts[0]!.measures.some((measure) => measure.harpPedals)).toBe(false);
    expect(diagnostics.all().some((entry) => entry.code === "musicxml-harp-pedals")).toBe(true);
  });
});
