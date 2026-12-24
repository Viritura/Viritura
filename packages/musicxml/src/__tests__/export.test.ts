import { readdirSync, readFileSync } from "node:fs";
import { DOMParser } from "@xmldom/xmldom";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { DiagnosticCollector, type Caesura, type NoteEvent, type Score } from "@viritura/core";
import { parseMnx } from "@viritura/format";
import { convertMusicXmlToMnx, convertMxlToMnx, convertScoreToMusicXml, convertScoreToMxl, MXL_MIME } from "../index";

const whole = (id: string, step = "C", octave = 4): NoteEvent => ({
  type: "event",
  id,
  duration: { base: "whole" },
  notes: [{ id: `${id}-note`, pitch: { step, octave } }],
});
function score(): Score {
  return {
    mnx: { version: 1 },
    metadata: { title: "A & B <Finale>", composer: "Composer" },
    global: { measures: [{ id: "m1", time: { count: 4, unit: 4 }, key: { fifths: 0 } }] },
    parts: [
      {
        id: "clarinet",
        name: "Clarinet",
        transposition: { interval: { staffDistance: 1, halfSteps: 2 } },
        measures: [{ sequences: [{ content: [whole("c1")] }] }],
      },
      { id: "cello", name: "Cello", measures: [{ sequences: [{ content: [whole("b1", "C", 3)] }] }] },
    ],
    layouts: [
      {
        id: "full",
        content: [
          { type: "staff", sources: [{ part: "clarinet" }] },
          { type: "staff", sources: [{ part: "cello" }] },
        ],
      },
      { id: "part", content: [{ type: "staff", sources: [{ part: "clarinet" }] }] },
    ],
    scores: [
      { name: "Full Score", layout: "full", useWritten: false },
      { name: "Clarinet", layout: "part", useWritten: true },
    ],
  };
}
const rest = (id: string): NoteEvent => ({ type: "event", id, duration: { base: "whole" }, rest: {} });
/** A flutist doubling piccolo: flute in m1 and m3, piccolo in m2, plus the cello. */
function doubling(): Score {
  const source = score();
  const piccolo = { interval: { staffDistance: -7, halfSteps: -12 }, prefersWrittenPitches: true };
  const bars = (active: readonly boolean[], id: string) =>
    active.map((sounding, i) => ({
      sequences: [{ content: [sounding ? whole(`${id}${i + 1}`, "A", 5) : rest(`${id}-rest${i + 1}`)] }],
    }));
  source.global.measures.push({ id: "m2" }, { id: "m3" });
  source.parts = [
    { id: "flute", name: "Flute", _x: { viritura: { midiProgram: 73 } }, measures: bars([true, false, true], "fl") },
    {
      id: "piccolo",
      name: "Piccolo",
      transposition: piccolo,
      _x: { viritura: { midiProgram: 72 } },
      measures: bars([false, true, false], "picc"),
    },
    { ...source.parts[1]!, measures: bars([true, true, true], "vc") },
  ];
  source.performers = [
    {
      name: "Flute 1",
      shortName: "Fl. 1",
      parts: ["flute", "piccolo"],
      instrumentChanges: ["flute", "piccolo", "flute"].map((part, i) => ({
        location: { measure: `m${i + 1}`, position: { fraction: [0, 1] } },
        part,
      })),
    },
  ];
  source.layouts![0]!.content = [
    { type: "staff", sources: [{ part: "flute" }, { part: "piccolo" }] },
    { type: "staff", sources: [{ part: "cello" }] },
  ];
  return source;
}
const document = (xml: string) =>
  new DOMParser({
    onError: (_level, message) => {
      throw new Error(message);
    },
  }).parseFromString(xml, "application/xml");
const texts = (xml: string, tag: string) =>
  Array.from(document(xml).getElementsByTagName(tag)).map((element) => element.textContent);

describe("MusicXML export", () => {
  it("exports selected-view and house-style instrument-label visibility", () => {
    const source = score();
    source.parts[0]!.shortName = "Cl.";
    source.scores![0]!.instrumentNameDisplay = { firstSystem: "hidden", subsequentSystems: "short" };
    const selected = document(convertScoreToMusicXml(source, { scoreIndex: 0 }).xml);
    const first = selected.getElementsByTagName("score-part")[0]!;
    expect(first.getElementsByTagName("part-name")[0]?.getAttribute("print-object")).toBe("no");
    expect(first.getElementsByTagName("part-abbreviation")[0]?.hasAttribute("print-object")).toBe(false);

    delete source.scores![0]!.instrumentNameDisplay;
    source.instrumentNameDisplayDefaults = {
      score: { firstSystem: "full", subsequentSystems: "hidden" },
    };
    const housed = document(convertScoreToMusicXml(source, { scoreIndex: 0 }).xml);
    expect(housed.getElementsByTagName("part-name")[0]?.hasAttribute("print-object")).toBe(false);
    expect(housed.getElementsByTagName("part-abbreviation")[0]?.getAttribute("print-object")).toBe("no");
  });

  it.each([
    ["full", "full", true, false],
    ["short", "short", false, true],
    ["full", "short", true, true],
    ["hidden", "hidden", false, false],
  ] as const)(
    "exports %s/%s label policy using MusicXML visibility flags",
    (firstSystem, subsequentSystems, nameVisible, abbreviationVisible) => {
      const source = score();
      source.parts[0]!.shortName = "Cl.";
      source.scores![0]!.instrumentNameDisplay = { firstSystem, subsequentSystems };
      const xml = document(convertScoreToMusicXml(source, { scoreIndex: 0 }).xml);
      const part = xml.getElementsByTagName("score-part")[0]!;
      expect(part.getElementsByTagName("part-name")[0]?.getAttribute("print-object")).toBe(nameVisible ? null : "no");
      expect(part.getElementsByTagName("part-abbreviation")[0]?.getAttribute("print-object")).toBe(
        abbreviationVisible ? null : "no",
      );
    },
  );

  it("exports visibility from standard layout label references when no display policy is set", () => {
    const source = score();
    source.parts[0]!.shortName = "Cl.";
    source.parts[1]!.shortName = "Vc.";
    source.layouts![0]!.content[0] = {
      type: "staff",
      sources: [{ part: "clarinet" }],
      labelRef: { ref: "name" },
    };
    source.layouts![0]!.content[1] = {
      type: "staff",
      sources: [{ part: "cello" }],
      labelRef: { ref: "shortName" },
    };
    const xml = document(convertScoreToMusicXml(source, { scoreIndex: 0 }).xml);
    const parts = xml.getElementsByTagName("score-part");
    expect(parts[0]?.getElementsByTagName("part-name")[0]?.hasAttribute("print-object")).toBe(false);
    expect(parts[0]?.getElementsByTagName("part-abbreviation")[0]?.getAttribute("print-object")).toBe("no");
    expect(parts[1]?.getElementsByTagName("part-name")[0]?.getAttribute("print-object")).toBe("no");
    expect(parts[1]?.getElementsByTagName("part-abbreviation")[0]?.hasAttribute("print-object")).toBe(false);
  });

  it("reports enclosures that MusicXML cannot represent, including full-measure rests", () => {
    const source = score();
    source.parts[0]!.measures[0]!.sequences = [
      {
        content: [
          {
            type: "event",
            duration: { base: "quarter", dots: 1 },
            notes: [
              { pitch: { step: "C", octave: 4 }, markings: { enclosure: { symbol: "brackets" } } },
              { pitch: { step: "E", octave: 4 } },
            ],
          },
          {
            type: "event",
            duration: { base: "quarter", dots: 1 },
            rest: {
              markings: { enclosure: { symbol: "parentheses" } },
            },
          },
        ],
      },
    ];
    source.parts[1]!.measures[0]!.sequences = [
      {
        content: [],
        fullMeasure: {
          visualDuration: { base: "whole" },
          markings: { enclosure: { symbol: "brackets" } },
        },
      },
    ];
    const result = convertScoreToMusicXml(source);
    expect(result.diagnostics.filter((entry) => entry.code === "musicxml-enclosure")).toHaveLength(3);
    expect(texts(result.xml, "rest")).toHaveLength(2);
  });

  it("diagnoses part-wide and between-staves text when exporting MusicXML", () => {
    const source = score();
    source.parts[0]!.staves = 2;
    source.parts[0]!.measures[0]!.sequences = [
      { staff: 1, content: [whole("upper")] },
      { staff: 2, content: [whole("lower", "C", 3)] },
    ];
    source.parts[0]!.measures[0]!.expressions = [
      { text: [{ text: "shared" }], position: { fraction: [0, 1] }, placement: "between" },
      { text: [{ text: "below" }], position: { fraction: [1, 2] }, placement: "below" },
    ];
    const result = convertScoreToMusicXml(source);
    expect(result.diagnostics.filter((entry) => entry.code === "musicxml-part-text-scope")).toHaveLength(2);
    expect(result.diagnostics.filter((entry) => entry.code === "musicxml-text-between")).toHaveLength(1);
    const directions = Array.from(document(result.xml).getElementsByTagName("direction"));
    const wordDirection = (word: string) => directions.find((direction) => direction.textContent?.includes(word))!;
    expect(wordDirection("shared").getAttribute("placement")).toBe("below");
    expect(wordDirection("shared").getElementsByTagName("staff")[0]?.textContent).toBe("1");
    expect(wordDirection("below").getElementsByTagName("staff")[0]?.textContent).toBe("2");
  });

  it("diagnoses all-unplayed diagrams rather than emitting a schema-invalid empty frame", () => {
    const source = score();
    source.parts[0]!.chordSymbolVisibility = "show";
    source.global.measures[0]!.chordSymbols = [
      {
        position: { fraction: [0, 1] },
        root: { step: "C" },
        fretboards: [{ partId: "clarinet", frameStrings: 6, frameFrets: 4, frameNotes: [] }],
      },
    ];
    const diagnostics = new DiagnosticCollector();
    const exported = convertScoreToMusicXml(source, { diagnostics });
    expect(texts(exported.xml, "frame")).toHaveLength(0);
    expect(diagnostics.all().some((entry) => entry.code === "musicxml-frame-empty")).toBe(true);
  });
  it("exports only the instrument's frame and round-trips its full musical structure", () => {
    const source = score();
    source.parts[0]!.chordSymbolVisibility = "show";
    source.parts[1]!.chordSymbolVisibility = "show";
    const frame = {
      partId: "clarinet",
      frameStrings: 6,
      frameFrets: 4,
      firstFret: { fret: 3, text: "III", location: "right" as const },
      unplayed: "",
      frameNotes: [
        { string: 6, fret: 3, fingering: "1", barre: "start" as const },
        { string: 2, fret: 0 },
        { string: 1, fret: 3, barre: "stop" as const },
      ],
    };
    source.global.measures[0]!.chordSymbols = [
      {
        position: { fraction: [0, 1] },
        root: { step: "C" },
        fretboards: [frame, { ...frame, partId: "cello", frameStrings: 4, frameNotes: [{ string: 1, fret: 3 }] }],
      },
    ];
    const xml = convertScoreToMusicXml(source).xml;
    expect(texts(xml, "frame-strings")).toEqual(["6", "4"]);
    const imported = parseMnx(convertMusicXmlToMnx(xml, { includeVendorExtensions: true }));
    expect(
      imported.global.measures[0]!.chordSymbols![0]!.fretboards?.map((entry) => ({
        ...entry,
        partId: source.parts[imported.parts.findIndex((part) => part.id === entry.partId)]!.id,
      })),
    ).toEqual(source.global.measures[0]!.chordSymbols![0]!.fretboards);
    expect(texts(convertScoreToMusicXml(source, { scoreIndex: 1 }).xml, "frame-strings")).toEqual(["6"]);
  });

  it("round-trips hidden chord symbols as print-object=no", () => {
    const source = score();
    source.global.measures[0]!.chordSymbols = [
      { position: { fraction: [0, 1] }, root: { step: "D" }, quality: "major" },
      { position: { fraction: [1, 2] }, root: { step: "D" }, quality: "major", hide: true },
    ];
    const xml = convertScoreToMusicXml(source).xml;
    const imported = parseMnx(convertMusicXmlToMnx(xml, { includeVendorExtensions: true }));
    expect(imported.global.measures[0]!.chordSymbols).toEqual(source.global.measures[0]!.chordSymbols);
  });

  it.each([
    ["circled", "circled"],
    ["slashed", "slashed"],
    ["backSlashed", "back slashed"],
  ] as const)("round-trips the %s notehead", (shape, musicXmlShape) => {
    const source = score();
    const event = source.parts[0]!.measures[0]!.sequences[0]!.content[0] as NoteEvent;
    event.notes![0]!.notehead = { shape };
    const xml = convertScoreToMusicXml(source).xml;
    expect(texts(xml, "notehead")).toContain(musicXmlShape);
    const imported = parseMnx(convertMusicXmlToMnx(xml));
    const importedEvent = imported.parts[0]!.measures[0]!.sequences[0]!.content[0] as NoteEvent;
    expect(importedEvent.notes![0]!.notehead).toEqual({ shape });
  });

  it.each([
    ["down", 8, 1],
    ["up", 8, -1],
    ["down", 15, 2],
    ["up", 15, -2],
  ] as const)("round-trips %s size %i across measures with an inclusive mid-measure end", (type, size, value) => {
    const note = (step: string) =>
      `<note><pitch><step>${step}</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>`;
    const xml = `<score-partwise version="4.0">
      <part-list><score-part id="P1"><part-name>Test</part-name></score-part></part-list>
      <part id="P1">
        <measure number="1">
          <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
          ${note("C")}
          <direction><direction-type><octave-shift type="${type}" size="${size}"/></direction-type></direction>
          ${note("G")}${note("A")}${note("B")}
        </measure>
        <measure number="2">
          <direction><direction-type><octave-shift type="continue" size="${size}"/></direction-type></direction>
          ${note("G")}${note("A")}
          <direction><direction-type><octave-shift type="stop" size="${size}"/></direction-type></direction>
          ${note("B")}${note("C")}
        </measure>
      </part>
    </score-partwise>`;
    const imported = convertMusicXmlToMnx(xml);
    const decoded = parseMnx(imported);
    expect(decoded.parts[0]!.measures[0]!.ottavas![0]).toMatchObject({
      value,
      position: { fraction: [1, 4] },
      end: { measure: decoded.global.measures[1]!.id, position: { fraction: [1, 4] } },
    });
    const exported = convertScoreToMusicXml(decoded).xml;
    expect(texts(exported, "octave")).toEqual(Array(8).fill("5"));
    expect(texts(exported, "step")).toEqual(["C", "G", "A", "B", "G", "A", "B", "C"]);
    const roundtrip = parseMnx(convertMusicXmlToMnx(exported));
    expect(roundtrip.parts[0]!.measures[0]!.ottavas).toEqual(
      decoded.parts[0]!.measures[0]!.ottavas!.map((span) => ({
        ...span,
        end: { ...span.end, measure: roundtrip.global.measures[1]!.id },
      })),
    );
    for (let mi = 0; mi < 2; mi++)
      expect(roundtrip.parts[0]!.measures[mi]!.sequences[0]!.content).toMatchObject(
        decoded.parts[0]!.measures[mi]!.sequences[0]!.content.map((event) => {
          if (event.type !== "event") throw new Error("Expected ordinary event.");
          return { notes: event.notes?.map((note) => ("pitch" in note ? { pitch: note.pitch } : {})) };
        }),
      );
  });

  it.each(["voice", "staff"] as const)("preserves concurrent %s-scoped spans despite XML voice order", (scope) => {
    const staff = scope === "staff" ? 2 : 1;
    const shift = (type: string, voice: number, staff: number, offset: number) => `<direction>
      <direction-type><octave-shift type="${type}" size="${voice === 1 ? 8 : 15}" number="${scope === "staff" ? 1 : voice}"/></direction-type>
      <offset>${offset}</offset>${scope === "voice" ? `<voice>${voice}</voice>` : ""}<staff>${staff}</staff>
    </direction>`;
    const notes = (voice: number, staff: number) =>
      ["G", "A", "B", "C"]
        .map(
          (step) => `<note><pitch><step>${step}</step><octave>${voice === 1 ? 5 : 3}</octave></pitch>
            <duration>1</duration><voice>${voice}</voice><type>quarter</type><staff>${staff}</staff></note>`,
        )
        .join("");
    const xml = `<score-partwise version="4.0">
      <part-list><score-part id="P1"><part-name>Test</part-name></score-part></part-list>
      <part id="P1"><measure number="1">
        <attributes><divisions>1</divisions><staves>${staff}</staves><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
        ${notes(1, 1)}
        ${shift("down", 1, 1, -3)}${shift("stop", 1, 1, -1)}
        <backup><duration>4</duration></backup>
        ${shift("up", 2, staff, 0)}${notes(2, staff)}${shift("stop", 2, staff, -3)}
      </measure></part>
    </score-partwise>`;
    const decoded = parseMnx(convertMusicXmlToMnx(xml));
    const spans = decoded.parts[0]!.measures[0]!.ottavas!;
    expect(spans).toHaveLength(2);
    expect(spans).toContainEqual(
      expect.objectContaining({
        value: 1,
        ...(scope === "voice" ? { voice: "v1" } : {}),
        staff: 1,
        position: { fraction: [1, 4] },
        end: { measure: decoded.global.measures[0]!.id, position: { fraction: [1, 2] } },
      }),
    );
    expect(spans).toContainEqual(
      expect.objectContaining({
        value: -2,
        ...(scope === "voice" ? { voice: "v2" } : {}),
        staff,
        end: { measure: decoded.global.measures[0]!.id, position: { fraction: [0, 1] } },
      }),
    );
    const exported = convertScoreToMusicXml(decoded).xml;
    expect(texts(exported, "octave")).toEqual(["5", "5", "5", "5", "3", "3", "3", "3"]);
    const roundtrip = parseMnx(convertMusicXmlToMnx(exported));
    expect(roundtrip.parts[0]!.measures[0]!.ottavas).toEqual(
      spans.map((span) => ({ ...span, end: { ...span.end, measure: roundtrip.global.measures[0]!.id } })),
    );
  });

  it("ends a staff-wide ottava before the next onset even when another voice sustains", () => {
    const source = score();
    const measure = source.parts[0]!.measures[0]!;
    measure.sequences = [
      { voice: "upper", content: [whole("sustain", "G", 5)] },
      {
        voice: "lower",
        content: [1, 2, 3, 4].map((i) => ({
          ...whole(`quarter${i}`, "C", 3),
          duration: { base: "quarter" },
        })),
      },
    ];
    measure.ottavas = [
      { value: 1, position: { fraction: [0, 1] }, end: { measure: "m1", position: { fraction: [0, 1] } } },
    ];
    const result = convertScoreToMusicXml(source, { scoreIndex: 1 });
    const imported = convertMusicXmlToMnx(result.xml);
    expect(imported.parts[0]!.measures[0]!.ottavas![0]!.end.position.fraction).toEqual([0, 1]);
    expect(result.diagnostics).not.toContainEqual(expect.objectContaining({ code: "musicxml-ottava-endpoint" }));
  });

  it("warns and retains a legacy ottava stop that is not an event onset", () => {
    const source = score();
    source.parts[0]!.measures[0]!.ottavas = [
      { value: 1, position: { fraction: [0, 1] }, end: { measure: "m1", position: { fraction: [1, 2] } } },
    ];
    const result = convertScoreToMusicXml(source, { scoreIndex: 1 });
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "musicxml-ottava-endpoint" }));
    expect(texts(result.xml, "octave")).toEqual(["4"]);
    expect(convertMusicXmlToMnx(result.xml).parts[0]!.measures[0]!.ottavas![0]!.end.position.fraction).toEqual([0, 1]);
  });

  it("round-trips shared fermata identity, exact anchor and settings across overlapping rhythms and part exports", () => {
    const source = score();
    source.global.measures[0]!.fermatas = [
      { id: "shared-hold", position: { fraction: [3, 4] }, multiplier: 2.75, clickBehavior: "keepClicking" },
    ];
    source.parts[1]!.measures[0]!.sequences[0]!.content = [
      { ...whole("start"), duration: { base: "half", dots: 1 } },
      { ...whole("end"), duration: { base: "quarter" } },
    ];
    for (const scoreIndex of [0, 1]) {
      const xml = convertScoreToMusicXml(source, { scoreIndex }).xml;
      expect(texts(xml, "fermata")).toHaveLength(scoreIndex === 0 ? 2 : 1);
      const imported = parseMnx(convertMusicXmlToMnx(xml, { includeVendorExtensions: true }));
      expect(imported.global.measures[0]!.fermatas).toEqual(source.global.measures[0]!.fermatas);
      expect(imported.parts[0]!.measures[0]!.sequences[0]!.content[0]).not.toHaveProperty("fermata");
    }
  });

  it.each<[string, string, string[][]]>([
    ["C7b9", "dominant", [["9", "-1", "add"]]],
    ["C7#5", "dominant", [["5", "1", "alter"]]],
    ["Caug(b5)", "augmented", [["5", "-2", "alter"]]],
    ["Cdim(#5)", "diminished", [["5", "2", "alter"]]],
    ["C7sus4", "suspended-fourth", [["7", "0", "add"]]],
    ["Csus4add9", "suspended-fourth", [["9", "0", "add"]]],
    ["Cø6", "diminished", [["6", "0", "add"]]],
  ])("preserves %s using MusicXML kind-relative alterations", (rawText, kind, expected) => {
    const source = score();
    source.global.measures[0]!.chordSymbols = [{ position: { fraction: [0, 1] }, rawText }];
    const xml = convertScoreToMusicXml(source, { scoreIndex: 0 }).xml;
    const harmony = document(xml).getElementsByTagName("harmony")[0]!;
    expect(harmony.getElementsByTagName("kind")[0]!.textContent).toBe(kind);
    expect(
      Array.from(harmony.getElementsByTagName("degree")).map((degree) =>
        ["degree-value", "degree-alter", "degree-type"].map((tag) => degree.getElementsByTagName(tag)[0]!.textContent),
      ),
    ).toEqual(expected);
  });

  it.each([
    { name: "treble", clef: { sign: "G", staffPosition: -2 }, line: "2" },
    { name: "bass", clef: { sign: "F", staffPosition: 2 }, line: "4" },
    { name: "alto", clef: { sign: "C", staffPosition: 0 }, line: "3" },
    { name: "tenor", clef: { sign: "C", staffPosition: 2 }, line: "4" },
  ] as const)("numbers the $name clef's line from 1 at the bottom of the staff", ({ clef, line }) => {
    const source = score();
    source.parts[0]!.measures[0]!.clefs = [{ clef }];
    const xml = convertScoreToMusicXml(source).xml;
    expect(texts(xml, "line")).toEqual([line]);
    const imported = parseMnx(convertMusicXmlToMnx(xml));
    expect(imported.parts[0]!.measures[0]!.clefs![0]!.clef).toEqual(clef);
  });

  it("numbers clef lines by how many lines the staff has at that point", () => {
    const source = score();
    source.global.measures.push({ id: "m2" });
    source.parts[1]!.measures.push({ sequences: [{ content: [whole("b2")] }] });
    const clef = { sign: "C", staffPosition: 0 } as const;
    source.parts[0]!.measures = [
      {
        clefs: [{ clef }, { clef, position: { fraction: [1, 2] } }],
        staffConfigs: [{ position: { fraction: [1, 2] }, config: { lines: 3 } }],
        sequences: [{ content: [whole("c1")] }],
      },
      { clefs: [{ clef }], sequences: [{ content: [whole("c2")] }] },
    ];
    expect(texts(convertScoreToMusicXml(source).xml, "line")).toEqual(["3", "2", "2"]);
  });

  it("exports the selected instruments without mutating the document and escapes metadata", () => {
    const source = score();
    const before = structuredClone(source);
    const result = convertScoreToMusicXml(source, { scoreIndex: 1 });
    expect(texts(result.xml, "part-name")).toEqual(["Clarinet"]);
    expect(texts(result.xml, "work-title")).toEqual(["A & B <Finale>"]);
    expect(texts(result.xml, "step")).toEqual(["D"]);
    expect(texts(result.xml, "chromatic")).toEqual(["-2"]);
    expect(texts(result.xml, "fifths")).toEqual(["2"]);
    expect(source).toEqual(before);
    expect(() => convertScoreToMusicXml(source, { scoreIndex: -1 })).toThrow(/selected score/);
  });

  it("includes instruments referenced only by staff changes and reports layout reflow", () => {
    const source = score();
    source.layouts![1]!.content = [{ type: "staff", id: "solo", sources: [{ part: "clarinet" }] }];
    source.scores![1]!.pages = [
      {
        systems: [
          {
            measure: "m1",
            staffChanges: [
              {
                staff: "solo",
                start: { measure: "m1", position: { fraction: [1, 2] } },
                sources: [{ part: "cello" }],
              },
            ],
          },
        ],
      },
    ];
    const result = convertScoreToMusicXml(source, { scoreIndex: 1 });
    expect(texts(result.xml, "part-name")).toEqual(["Clarinet", "Cello"]);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "musicxml-layout-reflow" }));
  });

  it("uses only staff 1 for an omitted source staff, even when both staves share a voice name", () => {
    const source = score();
    const clarinet = source.parts.find(({ id }) => id === "clarinet")!;
    delete clarinet.transposition;
    clarinet.staves = 2;
    clarinet.measures[0]!.sequences = [
      { voice: "shared", content: [whole("upper", "D")] },
      { staff: 2, voice: "shared", content: [whole("lower", "G")] },
    ];
    source.layouts![1]!.content = [{ type: "staff", sources: [{ part: "clarinet", voice: "shared" }] }];

    expect(texts(convertScoreToMusicXml(source, { scoreIndex: 1 }).xml, "step")).toEqual(["D"]);
    expect(texts(convertScoreToMusicXml(source).xml, "step")).toContain("G");
  });

  it("retains authored enharmonic key flips and concert spelling across key changes", () => {
    const source = score();
    source.parts = [source.parts[0]!];
    source.global.measures[0]!.key = { fifths: 4 };
    source.global.measures.push({ id: "m2", key: { fifths: 0 } });
    source.parts[0]!.transposition = { interval: { staffDistance: 1, halfSteps: 2 }, keyFifthsFlipAt: 6 };
    source.parts[0]!.measures[0]!.sequences = [{ content: [whole("flipped", "E")] }];
    source.parts[0]!.measures.push({ sequences: [{ content: [whole("natural")] }] });
    const xml = convertScoreToMusicXml(source, { scoreIndex: 1 }).xml;
    expect(texts(xml, "fifths")).toEqual(["-6", "2"]);
    expect(texts(xml, "step")).toEqual(["G", "D"]);
    expect(texts(xml, "diatonic")).toEqual(["-2", "-1"]);
    const imported = convertMusicXmlToMnx(xml);
    expect(imported.parts[0]!.measures[0]!.sequences![0]!.content[0]).toMatchObject({
      notes: [{ pitch: { step: "E", octave: 4 } }],
    });
    expect(imported.parts[0]!.measures[1]!.sequences![0]!.content[0]).toMatchObject({
      notes: [{ pitch: { step: "C", octave: 4 } }],
    });
  });

  it("exports a concert score with sounding notes and written-part transposition information", () => {
    const result = convertScoreToMusicXml(score(), { scoreIndex: 0 });
    expect(texts(result.xml, "step")).toEqual(["C", "C"]);
    expect(texts(result.xml, "concert-score")).toHaveLength(1);
    expect(texts(result.xml, "transpose")).toHaveLength(0);
    expect(texts(result.xml, "part-transpose")).toHaveLength(1);
    const imported = convertMusicXmlToMnx(result.xml);
    expect(imported.parts[0]!.measures[0]!.sequences![0]!.content[0]).toMatchObject({
      notes: [{ pitch: { step: "C", octave: 4 } }],
    });
  });

  it("retains polyphony, chords, spaces and exact nested tuplet durations", () => {
    const source = score();
    source.parts[0]!.measures[0]!.sequences = [
      {
        voice: "upper",
        content: [
          {
            type: "tuplet",
            inner: { multiple: 3, duration: { base: "quarter" } },
            outer: { multiple: 2, duration: { base: "quarter" } },
            content: [
              { ...whole("t1"), duration: { base: "quarter" } },
              {
                type: "tuplet",
                inner: { multiple: 3, duration: { base: "eighth" } },
                outer: { multiple: 2, duration: { base: "eighth" } },
                content: [1, 2, 3].map((i) => ({ ...whole(`inner${i}`), duration: { base: "eighth" } })),
              },
              { ...whole("t2"), duration: { base: "quarter" } },
            ],
          },
          { type: "space", duration: [1, 2] },
        ],
      },
      {
        voice: "lower",
        content: [
          { ...whole("chord"), notes: [{ pitch: { step: "C", octave: 4 } }, { pitch: { step: "E", octave: 4 } }] },
        ],
      },
    ];
    const xml = convertScoreToMusicXml(source, { scoreIndex: 1 }).xml;
    expect(texts(xml, "divisions")).toEqual(["9"]);
    expect(texts(xml, "actual-notes")).toContain("9");
    expect(texts(xml, "normal-notes")).toContain("4");
    expect(texts(xml, "chord")).toHaveLength(1);
    expect(texts(xml, "backup")).toHaveLength(1);
    expect(texts(xml, "forward")).toHaveLength(1);
    expect(new Set(texts(xml, "voice"))).toEqual(new Set(["1", "2"]));
  });

  it("uses pickup duration and meter-independent full-bar rests", () => {
    const source = score();
    source.global.measures[0]!.number = 0;
    source.parts[1]!.measures[0]!.sequences = [{ content: [{ ...whole("pick"), duration: { base: "quarter" } }] }];
    source.parts[0]!.measures[0]!.sequences = [{ content: [], fullMeasure: { visualDuration: { base: "whole" } } }];
    const xml = convertScoreToMusicXml(source, { scoreIndex: 0 }).xml;
    expect(document(xml).getElementsByTagName("measure")[0]!.getAttribute("implicit")).toBe("yes");
    expect(document(xml).getElementsByTagName("rest")[0]!.getAttribute("measure")).toBe("yes");
    expect(texts(xml, "duration")).toEqual(["1", "1"]);
  });

  it("round-trips an irregular-meter full-measure rest", () => {
    const source = score();
    source.global.measures[0]!.time = { count: 5, unit: 4 };
    source.parts[0]!.measures[0]!.sequences = [{ content: [], fullMeasure: { visualDuration: { base: "whole" } } }];
    source.parts[1]!.measures[0]!.sequences = [
      { content: [whole("whole"), { ...whole("quarter"), duration: { base: "quarter" } }] },
    ];

    const xml = convertScoreToMusicXml(source, { scoreIndex: 0 }).xml;
    const imported = parseMnx(convertMusicXmlToMnx(xml));
    expect(imported.parts[0]!.measures[0]!.sequences[0]).toMatchObject({
      content: [],
      fullMeasure: { visualDuration: { base: "whole" } },
    });
  });

  it("round-trips a local caesura on a 7/8 full-measure rest", () => {
    const source = score();
    source.global.measures[0]!.time = { count: 7, unit: 8 };
    source.parts[0]!.measures[0]!.sequences = [
      {
        content: [],
        fullMeasure: { visualDuration: { base: "whole" }, caesura: { style: "short" } },
      },
    ];
    source.parts[1]!.measures[0]!.sequences = [
      {
        content: [
          { ...whole("dotted-half"), duration: { base: "half", dots: 1 } },
          { ...whole("eighth"), duration: { base: "eighth" } },
        ],
      },
    ];

    const xml = convertScoreToMusicXml(source, { scoreIndex: 0 }).xml;
    expect(texts(xml, "caesura")).toEqual(["short"]);
    const imported = parseMnx(convertMusicXmlToMnx(xml, { includeVendorExtensions: true }));
    expect(imported.parts[0]!.measures[0]!.sequences[0]).toMatchObject({
      content: [],
      fullMeasure: { visualDuration: { base: "whole" }, caesura: { style: "short" } },
    });
    expect(imported.global.measures[0]!.caesura).toBeUndefined();
  });

  it.each<[Caesura, string, boolean, Caesura]>([
    [{ marks: 1 }, "single", false, { marks: 1 }],
    [{ style: "short", marks: 1 }, "short", true, { style: "short" }],
  ])(
    "exports a full-rest caesura %j without silently losing an incompatible shape",
    (caesura, value, warning, importedCaesura) => {
      const source = score();
      source.parts[0]!.measures[0]!.sequences = [
        {
          content: [],
          fullMeasure: { visualDuration: { base: "whole" }, caesura },
        },
      ];
      const result = convertScoreToMusicXml(source, { scoreIndex: 1 });
      expect(texts(result.xml, "caesura")).toEqual([value]);
      expect(result.diagnostics.some((diagnostic) => diagnostic.code === "musicxml-caesura")).toBe(warning);
      const imported = parseMnx(convertMusicXmlToMnx(result.xml, { includeVendorExtensions: true }));
      expect(imported.parts[0]!.measures[0]!.sequences[0]!.fullMeasure?.caesura).toEqual(importedCaesura);
    },
  );

  it.each(["event", "global"])("exports a single-stroke %s caesura", (kind) => {
    const source = score();
    if (kind === "global") source.global.measures[0]!.caesura = { marks: 1 };
    else
      source.parts[0]!.measures[0]!.sequences[0]!.content[0] = {
        ...whole("single"),
        markings: { caesura: { marks: 1 } },
      };
    expect(texts(convertScoreToMusicXml(source, { scoreIndex: 1 }).xml, "caesura")).toEqual(["single"]);
  });

  it("round-trips a shared fermata projected onto a full-measure rest", () => {
    const source = score();
    source.global.measures[0]!.fermatas = [{ id: "hold", position: { fraction: [1, 2] }, multiplier: 2 }];
    source.parts[0]!.measures[0]!.sequences = [{ content: [], fullMeasure: { visualDuration: { base: "whole" } } }];

    const xml = convertScoreToMusicXml(source, { scoreIndex: 0 }).xml;
    const imported = parseMnx(convertMusicXmlToMnx(xml, { includeVendorExtensions: true }));

    expect(imported.global.measures[0]!.fermatas).toEqual(source.global.measures[0]!.fermatas);
    expect(imported.parts[0]!.measures[0]!.sequences[0]!.fullMeasure).not.toHaveProperty("fermata");
  });

  it("applies fitted staff-meter scaling when calculating pickup duration", () => {
    const source = score();
    source.global.measures[0]!.number = 0;
    source.global.measures[0]!.time = { count: 2, unit: 4 };
    source.parts[0]!.measures[0]!.staffMeters = [
      { staff: 1, meter: { count: 6, unit: 8 }, synchronization: "fitMeasure" },
    ];
    source.parts[0]!.measures[0]!.sequences = [
      { content: [{ ...whole("fitted-pickup"), duration: { base: "half", dots: 1 } }] },
    ];
    source.parts[1]!.measures[0]!.sequences = [
      { content: [{ ...whole("short-pickup"), duration: { base: "quarter" } }] },
    ];

    const xml = convertScoreToMusicXml(source, { scoreIndex: 0 }).xml;
    const firstMeasure = document(xml).getElementsByTagName("part")[0]!.getElementsByTagName("measure")[0]!;
    expect(firstMeasure.getElementsByTagName("forward")).toHaveLength(0);
    expect(Array.from(firstMeasure.getElementsByTagName("duration")).map((duration) => duration.textContent)).toEqual([
      "2",
    ]);
  });

  it("materializes chained similes without duplicate event IDs", () => {
    const source = score();
    source.global.measures.push({ id: "m2" }, { id: "m3" });
    for (const part of source.parts)
      part.measures.push(
        { measureRepeat: { number: 1 }, sequences: [] },
        { measureRepeat: { number: 1 }, sequences: [] },
      );
    const xml = convertScoreToMusicXml(source, { scoreIndex: 1 }).xml;
    expect(texts(xml, "step")).toEqual(["D", "D", "D"]);
    expect(texts(xml, "measure-repeat")).toHaveLength(4);
  });

  it("preserves octave-shift sounding pitch and positioned hairpin boundaries on reimport", () => {
    const source = score();
    source.parts[0]!.measures[0]!.sequences = [
      { content: [1, 2, 3, 4].map((i) => ({ ...whole(`q${i}`, "C", 5), duration: { base: "quarter" } })) },
    ];
    source.parts[0]!.measures[0]!.ottavas = [
      { position: { fraction: [1, 4] }, value: 1, end: { measure: "m1", position: { fraction: [3, 4] } } },
    ];
    source.parts[0]!.measures[0]!.dynamics = [
      {
        type: "gradual",
        position: { fraction: [1, 4] },
        wedgeType: "increasing",
        end: { measure: "m1", position: { fraction: [3, 4] } },
      },
    ];
    const xml = convertScoreToMusicXml(source, { scoreIndex: 1 }).xml;
    expect(texts(xml, "octave")).toEqual(["5", "5", "5", "5"]);
    const imported = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });
    expect(imported.parts[0]!.measures[0]!.sequences![0]!.content).toHaveLength(4);
    for (const event of imported.parts[0]!.measures[0]!.sequences![0]!.content)
      expect(event).toMatchObject({ notes: [{ pitch: { step: "C", octave: 5 } }] });
    expect(imported.parts[0]!.measures[0]!.dynamics).toContainEqual(
      expect.objectContaining({
        position: { fraction: [1, 4] },
        end: { measure: expect.any(String), position: { fraction: [3, 4] } },
      }),
    );
  });

  it("writes a standard compressed archive whose declared .musicxml root can be imported", async () => {
    const result = await convertScoreToMxl(score(), { scoreIndex: 1 });
    const zip = await JSZip.loadAsync(result.bytes);
    expect(Object.keys(zip.files)[0]).toBe("mimetype");
    expect(await zip.file("mimetype")!.async("string")).toBe(MXL_MIME);
    expect(await zip.file("META-INF/container.xml")!.async("string")).toContain('full-path="score.musicxml"');
    expect((await convertMxlToMnx(result.bytes)).parts).toHaveLength(1);
    expect(Array.from(result.bytes.slice(8, 10))).toEqual([0, 0]);
  });

  it("keeps octave shifts voice-scoped and excludes another selected view's dynamics", () => {
    const source = score();
    const measure = source.parts[0]!.measures[0]!;
    measure.sequences = [
      { voice: "upper", content: [whole("upper", "C", 5)] },
      { voice: "lower", content: [whole("lower")] },
    ];
    measure.ottavas = [
      {
        position: { fraction: [0, 1] },
        end: { measure: "m1", position: { fraction: [0, 1] } },
        value: 1,
        voice: "upper",
      },
    ];
    measure.dynamics = [
      { id: "lower-dynamic", type: "immediate", value: "f", voice: "lower", position: { fraction: [0, 1] } },
    ];
    const full = convertScoreToMusicXml(source, { scoreIndex: 0 }).xml;
    const imported = convertMusicXmlToMnx(full);
    expect(imported.parts[0]!.measures[0]!.sequences!.map((sequence) => sequence.content[0])).toMatchObject([
      { notes: [{ pitch: { octave: 5 } }] },
      { notes: [{ pitch: { octave: 4 } }] },
    ]);
    expect(imported.parts[0]!.measures[0]!.ottavas![0]).toMatchObject({
      voice: imported.parts[0]!.measures[0]!.sequences![0]!.voice,
      end: { position: { fraction: [0, 1] } },
    });
    source.layouts![1]!.content = [{ type: "staff", sources: [{ part: "clarinet", voice: "upper" }] }];
    const selected = convertScoreToMusicXml(source, { scoreIndex: 1 }).xml;
    expect(texts(selected, "note")).toHaveLength(1);
    expect(texts(selected, "f")).toHaveLength(0);
    expect(texts(selected, "octave-shift")).toHaveLength(2);
  });

  it("resets preferred written octave transposition after an instrument change", () => {
    const source = doubling();
    source.parts.pop();
    source.performers![0]!.instrumentChanges![0]!.part = "piccolo";
    source.performers![0]!.instrumentChanges![1]!.part = "flute";
    source.performers![0]!.instrumentChanges!.pop();
    source.global.measures.pop();
    for (const part of source.parts) part.measures.pop();
    [source.parts[0]!.measures, source.parts[1]!.measures] = [source.parts[1]!.measures, source.parts[0]!.measures];
    source.layouts![0]!.content.pop();
    const xml = convertScoreToMusicXml(source, { scoreIndex: 0 }).xml;
    expect(texts(xml, "octave")).toEqual(["4", "5"]);
    expect(texts(xml, "chromatic")).toContain("0");
    const imported = convertMusicXmlToMnx(xml);
    for (const measure of imported.parts[0]!.measures)
      expect(measure.sequences![0]!.content[0]).toMatchObject({ notes: [{ pitch: { octave: 5 } }] });
  });

  it("exports a switching performer as one part with an instrument per MNX part", () => {
    const xml = document(convertScoreToMusicXml(doubling(), { scoreIndex: 0 }).xml);
    const parts = Array.from(xml.getElementsByTagName("score-part"));
    expect(parts.map((part) => part.getElementsByTagName("part-name")[0]?.textContent)).toEqual(["Flute 1", "Cello"]);
    expect(parts[0]!.getElementsByTagName("part-abbreviation")[0]?.textContent).toBe("Fl. 1");
    expect(
      Array.from(parts[0]!.getElementsByTagName("score-instrument")).map((instrument) => [
        instrument.getAttribute("id"),
        instrument.getElementsByTagName("instrument-name")[0]?.textContent,
      ]),
    ).toEqual([
      ["P1-I0", "Flute"],
      ["P1-I1", "Piccolo"],
    ]);
    expect(texts(parts[0]!.toString(), "midi-program")).toEqual(["74", "73"]);
    const [performer, cello] = Array.from(xml.getElementsByTagName("part"));
    const measures = Array.from(performer!.getElementsByTagName("measure"));
    expect(measures.map((measure) => measure.getElementsByTagName("instrument")[0]?.getAttribute("id"))).toEqual([
      "P1-I0",
      "P1-I1",
      "P1-I0",
    ]);
    expect(measures.map((measure) => texts(measure.toString(), "words"))).toEqual([[], ["Piccolo"], ["Flute"]]);
    expect(measures.map((measure) => measure.getElementsByTagName("transpose").length)).toEqual([0, 1, 1]);
    expect(measures.map((measure) => texts(measure.toString(), "octave-change"))).toEqual([[], ["1", "1"], []]);
    expect(texts(cello!.toString(), "note")).toHaveLength(3);
  });

  it("exports a mid-measure instrument change as the incoming part's own voice", () => {
    const source = doubling();
    const half = (id: string, sounding: boolean): NoteEvent => ({
      ...(sounding ? whole(id, "A", 5) : rest(id)),
      duration: { base: "half" },
    });
    source.performers![0]!.instrumentChanges![1]!.location.position = { fraction: [1, 2] };
    source.parts[0]!.measures[1]!.sequences = [{ content: [half("fl-a", true), half("fl-b", false)] }];
    source.parts[1]!.measures[1]!.sequences = [{ content: [half("picc-a", false), half("picc-b", true)] }];
    const diagnostics = new DiagnosticCollector();
    const xml = document(convertScoreToMusicXml(source, { scoreIndex: 0, diagnostics }).xml);
    const measure = xml.getElementsByTagName("part")[0]!.getElementsByTagName("measure")[1]!;
    const notes = Array.from(measure.getElementsByTagName("note")).filter(
      (note) => !note.getElementsByTagName("rest")[0],
    );
    expect(notes.map((note) => note.getElementsByTagName("instrument")[0]?.getAttribute("id"))).toEqual([
      "P1-I0",
      "P1-I1",
    ]);
    expect(new Set(notes.map((note) => texts(note.toString(), "voice")[0])).size).toBe(2);
    expect(diagnostics.all().map((diagnostic) => diagnostic.code)).toContain("musicxml-mid-measure-instrument-change");
  });

  it("honors instrument-change label style and per-measure entry overrides", () => {
    const source = doubling();
    source.instrumentChangeStyle = { showChangeLabel: false };
    source.parts[0]!.measures[2]!.condensingLabels = [{ slot: "entry", hidden: false, text: "Take flute" }];
    expect(texts(convertScoreToMusicXml(source, { scoreIndex: 0 }).xml, "words")).toEqual(["Take flute"]);
    delete source.instrumentChangeStyle;
    source.parts[1]!.measures[1]!.condensingLabels = [{ slot: "entry", hidden: true }];
    expect(texts(convertScoreToMusicXml(source, { scoreIndex: 0 }).xml, "words")).toEqual(["Take flute"]);
  });

  it("keeps a performer's parts separate when they do not share staves or a selection", () => {
    const source = doubling();
    source.parts[1]!.staves = 2;
    source.layouts![0]!.content[0] = {
      type: "staff",
      sources: [{ part: "flute" }, { part: "piccolo" }, { part: "piccolo", staff: 2 }],
    };
    expect(texts(convertScoreToMusicXml(source, { scoreIndex: 0 }).xml, "part-name")).toEqual([
      "Flute",
      "Piccolo",
      "Cello",
    ]);
    const extract = doubling();
    extract.layouts![1]!.content = [{ type: "staff", sources: [{ part: "piccolo" }] }];
    const xml = convertScoreToMusicXml(extract, { scoreIndex: 1 }).xml;
    expect(texts(xml, "part-name")).toEqual(["Piccolo"]);
    expect(texts(xml, "words")).toEqual([]);
  });

  it("retains shared caesuras, bounded arpeggios and grace color without inventing playback timing", () => {
    const source = score();
    const event = whole("ranged");
    event.markings = { trill: { accidental: 2 }, ornaments: ["shortTrill", "trillMordent"] };
    event.notes = [
      { id: "low", pitch: { step: "C", octave: 4 } },
      { pitch: { step: "E", octave: 4 } },
      { id: "high", pitch: { step: "G", octave: 4 } },
      { pitch: { step: "C", octave: 5 } },
    ];
    source.global.measures[0]!.caesura = {};
    source.parts[0]!.measures[0]!.arpeggios = [{ span: { start: "low", end: "high" }, direction: "up" }];
    source.parts[0]!.measures[0]!.expressions = [
      { id: "alpha", position: { fraction: [0, 1] }, text: [{ text: "Color", style: { color: "#12345680" } }] },
    ];
    source.parts[0]!.measures[0]!.sequences = [
      {
        content: [
          {
            type: "grace",
            graceType: "stealPrevious",
            color: "#ff0000",
            content: [{ ...whole("grace"), duration: { base: "eighth" } }],
          },
          event,
        ],
      },
    ];
    const result = convertScoreToMusicXml(source, { scoreIndex: 1 });
    expect(texts(result.xml, "caesura")).toEqual(["normal"]);
    expect(texts(result.xml, "arpeggiate")).toHaveLength(3);
    expect(document(result.xml).getElementsByTagName("note")[0]!.getAttribute("color")).toBe("#FF0000");
    expect(document(result.xml).getElementsByTagName("words")[0]!.getAttribute("color")).toBe("#80123456");
    expect(texts(result.xml, "accidental-mark")).toEqual(["double-sharp"]);
    expect(
      Array.from(document(result.xml).getElementsByTagName("other-ornament")).map((ornament) =>
        ornament.getAttribute("smufl"),
      ),
    ).toEqual(["ornamentShortTrill", "ornamentTrillMordent"]);
    expect(result.diagnostics.some((diagnostic) => diagnostic.code === "musicxml-grace-timing")).toBe(true);
  });

  it("preserves same-note lyric extenders and diagnoses missing extract targets", () => {
    const source = score();
    const event = whole("lyric");
    event.lyrics = { lines: { verse: { text: "Sustain", extender: { show: true, target: "lyric" } } } };
    source.parts[0]!.measures[0]!.sequences = [{ content: [event] }];
    const xml = convertScoreToMusicXml(source, { scoreIndex: 1 }).xml;
    expect(document(xml).getElementsByTagName("extend")[0]!.hasAttribute("type")).toBe(false);
    event.lyrics.lines.verse!.extender!.target = "excluded";
    const missing = convertScoreToMusicXml(source, { scoreIndex: 1 });
    expect(texts(missing.xml, "extend")).toHaveLength(0);
    expect(missing.diagnostics.some((diagnostic) => diagnostic.code === "musicxml-lyric-target")).toBe(true);
  });

  it("reports nonportable playback and layout information and rejects overfilled bars", () => {
    const source = score();
    source.global.measures[0]!.gradualTempo = {
      kind: "rit",
      position: { fraction: [0, 1] },
      end: { measure: "m1", position: { fraction: [1, 1] } },
      endBpm: 60,
    };
    const diagnostics = new DiagnosticCollector();
    const result = convertScoreToMusicXml(source, { scoreIndex: 1, diagnostics });
    expect(result.diagnostics.some((entry) => entry.code === "musicxml-tempo-ramp")).toBe(true);
    source.parts[0]!.measures[0]!.sequences[0]!.content.push(whole("overflow"));
    expect(() => convertScoreToMusicXml(source, { scoreIndex: 1 })).toThrow(/overfills/);
  });
});

const fixtures = new URL("../../../../mnx/fixtures/notation/", import.meta.url);
describe("MNX interoperability fixtures", () => {
  it.each(readdirSync(fixtures).filter((name) => name.endsWith(".mnx")))(
    "exports %s as MusicXML 4.0",
    (name) => {
      const source = parseMnx(JSON.parse(readFileSync(new URL(name, fixtures), "utf8")));
      if (name === "beat-count-issues.mnx") {
        expect(() => convertScoreToMusicXml(source)).toThrow(/overfills/);
        return;
      }
      const xml = convertScoreToMusicXml(source).xml;
      const output = document(xml);
      expect(output.documentElement?.getAttribute("version")).toBe("4.0");
      expect(output.getElementsByTagName("part").length).toBe(source.parts.length);
    },
    // Rhapsody in Blue exports ~10 MB of XML; parallel CI workspaces slow it well past local timings.
    120_000,
  );
});
