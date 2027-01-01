import { describe, it, expect } from "vitest";
import { collectScoreEventSpans } from "@viritura/core";
import { parseMnx } from "@viritura/format";
import { DiagnosticCollector } from "../index";
import { convertMusicXmlToMnx } from "../convert";

// ─── Helper: wrap a single-part MusicXML score ──────────────────────

function wrapScore(
  partContent: string,
  opts: {
    partName?: string;
    partId?: string;
    divisions?: number;
    time?: string;
    key?: string;
    clef?: string;
    staves?: number;
  } = {},
): string {
  const {
    partName = "Test",
    partId = "P1",
    divisions = 1,
    time = "<beats>4</beats><beat-type>4</beat-type>",
    key = "<fifths>0</fifths>",
    clef = "<sign>G</sign><line>2</line>",
    staves,
  } = opts;

  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="${partId}"><part-name>${partName}</part-name></score-part>
  </part-list>
  <part id="${partId}">
    <measure number="1">
      <attributes>
        <divisions>${divisions}</divisions>
        <key>${key}</key>
        <time>${time}</time>
        ${staves === undefined ? "" : `<staves>${staves}</staves>`}
        <clef>${clef}</clef>
      </attributes>
      ${partContent}
    </measure>
  </part>
</score-partwise>`;
}

// ═══════════════════════════════════════════════════════════════════════
// Basic functionality
// ═══════════════════════════════════════════════════════════════════════

describe("convertMusicXmlToMnx — basics", () => {
  it("converts a minimal single-note score with document version 1", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml);

    expect(result.mnx.version).toBe(1);
    expect(result.parts).toHaveLength(1);
    expect(result.parts[0]!.name).toBe("Test");

    expect(result.global.measures).toHaveLength(1);
    expect(result.global.measures[0]!.time).toEqual({ count: 4, unit: 4 });
    expect(result.global.measures[0]!.key).toEqual({ fifths: 0 });

    const measure = result.parts[0]!.measures[0]!;
    expect(measure.clefs![0]!.clef).toEqual({ sign: "G", staffPosition: -2 });
    expect(measure.sequences).toHaveLength(1);

    const event = measure.sequences![0]!.content[0]! as {
      duration: { base: string };
      notes: { pitch: { step: string; octave: number } }[];
    };
    expect(event.duration).toEqual({ base: "whole" });
    expect(event.notes).toHaveLength(1);
    expect(event.notes![0]!.pitch).toEqual({ step: "C", octave: 4 });
  });

  it("preserves accidental display intent and enclosure", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>F</step><alter>1</alter><octave>4</octave></pitch>
        <duration>1</duration>
        <type>quarter</type>
        <accidental>sharp</accidental>
      </note>
      <note>
        <pitch><step>F</step><alter>1</alter><octave>4</octave></pitch>
        <duration>1</duration>
        <type>quarter</type>
        <accidental cautionary="yes" parentheses="yes">sharp</accidental>
      </note>
      <note>
        <pitch><step>F</step><alter>1</alter><octave>4</octave></pitch>
        <duration>1</duration>
        <type>quarter</type>
        <accidental editorial="yes" bracket="yes">sharp</accidental>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml);
    const events = result.parts[0]!.measures[0]!.sequences![0]!.content as Array<{
      notes: Array<{ accidentalDisplay?: unknown }>;
    }>;

    expect(events[0]!.notes[0]!.accidentalDisplay).toEqual({ show: true });
    expect(events[1]!.notes[0]!.accidentalDisplay).toEqual({
      show: true,
      force: true,
      enclosure: { symbol: "parentheses" },
    });
    expect(events[2]!.notes[0]!.accidentalDisplay).toEqual({
      show: true,
      force: true,
      enclosure: { symbol: "brackets" },
    });
  });

  it("handles multiple voices", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>E</step><octave>5</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <voice>1</voice>
      </note>
      <backup><duration>4</duration></backup>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <voice>2</voice>
      </note>
    `);

    const result = convertMusicXmlToMnx(xml);
    const measure = result.parts[0]!.measures[0]!;
    expect(measure.sequences).toHaveLength(2);
  });

  it("preserves rest events", () => {
    const xml = wrapScore(`
      <note>
        <rest/>
        <duration>2</duration>
        <type>half</type>
      </note>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>2</duration>
        <type>half</type>
      </note>
    `);

    const result = convertMusicXmlToMnx(xml);
    const content = result.parts[0]!.measures[0]!.sequences![0]!.content;
    expect(content).toHaveLength(2);
    expect((content[0]! as { rest: unknown }).rest).toBeDefined();
    expect((content[0]! as { duration: { base: string } }).duration).toEqual({ base: "half" });
  });

  it("preserves an imported dotted rest spelling", () => {
    const xml = wrapScore(
      `
      <note>
        <rest/>
        <duration>3</duration>
        <type>half</type>
        <dot/>
      </note>
    `,
      { time: "<beats>3</beats><beat-type>4</beat-type>" },
    );

    const result = convertMusicXmlToMnx(xml);
    const event = result.parts[0]!.measures[0]!.sequences![0]!.content[0] as {
      duration: { base: string; dots?: number };
      rest: unknown;
    };
    expect(event.rest).toBeDefined();
    expect(event.duration).toEqual({ base: "half", dots: 1 });
  });

  it("imports a rest display position relative to the active clef", () => {
    const xml = wrapScore(`
      <note>
        <rest><display-step>D</display-step><display-octave>4</display-octave></rest>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);

    const result = convertMusicXmlToMnx(xml);
    const event = result.parts[0]!.measures[0]!.sequences![0]!.content[0] as {
      rest: { staffPosition?: number };
    };
    expect(event.rest).toEqual({ staffPosition: -5 });
  });

  it("uses an inherited staff clef for rest display positions", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Test</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><rest/><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="2">
      <note>
        <rest><display-step>B</display-step><display-octave>2</display-octave></rest>
        <duration>4</duration><type>whole</type>
      </note>
    </measure>
  </part>
</score-partwise>`;

    const result = convertMusicXmlToMnx(xml);
    const event = result.parts[0]!.measures[1]!.sequences![0]!.content[0] as {
      rest: { staffPosition?: number };
    };
    expect(event.rest).toEqual({ staffPosition: -2 });
  });

  it("does not apply a later mid-measure clef to an earlier rest in another voice", () => {
    const xml = wrapScore(
      `
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>1</duration><type>quarter</type><voice>1</voice>
      </note>
      <attributes><clef><sign>F</sign><line>4</line></clef></attributes>
      <note><rest/><duration>1</duration><type>quarter</type><voice>1</voice></note>
      <backup><duration>2</duration></backup>
      <note>
        <rest><display-step>D</display-step><display-octave>4</display-octave></rest>
        <duration>2</duration><type>half</type><voice>2</voice>
      </note>
    `,
      { time: "<beats>2</beats><beat-type>4</beat-type>" },
    );

    const result = convertMusicXmlToMnx(xml);
    const event = result.parts[0]!.measures[0]!.sequences![1]!.content[0] as {
      rest: { staffPosition?: number };
    };
    expect(event.rest).toEqual({ staffPosition: -5 });
  });

  it("handles ties across notes", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>2</duration>
        <type>half</type>
        <tie type="start"/>
      </note>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>2</duration>
        <type>half</type>
        <tie type="stop"/>
      </note>
    `);

    const result = convertMusicXmlToMnx(xml);
    const content = result.parts[0]!.measures[0]!.sequences![0]!.content;
    const ev0 = content[0]! as { notes: { ties?: { target: string }[] }[] };
    const ev1 = content[1]! as { notes: { id?: string }[] };
    expect(ev0.notes[0]!.ties).toBeDefined();
    const targetId = ev0.notes[0]!.ties![0]!.target;
    expect(ev1.notes[0]!.id).toBe(targetId);
  });

  it("resolves ties that span a barline", () => {
    // A tie starting at the end of measure 1 and stopping at the start of
    // measure 2 must resolve: the stop note adopts the id the start note's
    // tie targets. The tie-pairing state must persist across measures.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Test</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration><type>whole</type>
        <tie type="start"/>
      </note>
    </measure>
    <measure number="2">
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration><type>whole</type>
        <tie type="stop"/>
      </note>
    </measure>
  </part>
</score-partwise>`;

    const result = convertMusicXmlToMnx(xml);
    const measures = result.parts[0]!.measures;
    const startEv = measures[0]!.sequences![0]!.content[0]! as {
      notes: { ties?: { target: string }[] }[];
    };
    const stopEv = measures[1]!.sequences![0]!.content[0]! as {
      notes: { id?: string }[];
    };
    const targetId = startEv.notes[0]!.ties![0]!.target;
    expect(targetId).toBeDefined();
    // The cross-barline target must point at the stop note's id (not dangle).
    expect(stopEv.notes[0]!.id).toBe(targetId);
  });

  it("reinterprets an orphan tie-start (no matching stop) as laissez-vibrer", () => {
    // A <tie type="start"> with no matching <tie type="stop"> anywhere in the
    // part is malformed (or a let-ring drawn without a destination). It must
    // NOT leave a dangling target pointing at a note that never exists.
    // (Rhapsody in Blue P28 mm.242-246.)
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration><type>whole</type>
        <tie type="start"/>
      </note>
    `);

    const result = convertMusicXmlToMnx(xml);
    const ev0 = result.parts[0]!.measures[0]!.sequences![0]!.content[0]! as {
      notes: { ties?: { target?: string; lv?: boolean }[] }[];
    };
    const tie = ev0.notes[0]!.ties![0]!;
    expect(tie.target).toBeUndefined();
    expect(tie.lv).toBe(true);
  });

  it("detects a slur stop in a second <notations> block", () => {
    // MusicXML allows multiple sibling <notations> elements on one note. The
    // slur stop here lives in a SECOND <notations> block (the first holds an
    // articulation). Reading only the first block silently drops the stop,
    // leaving the slur target dangling. (Rhapsody in Blue m75 P1.)
    const xml = wrapScore(
      `
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type><notations><slur type="start" number="1"/></notations></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type>
        <notations><articulations><staccato/></articulations></notations>
        <notations><slur type="stop" number="1"/></notations>
      </note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>
    `,
    );
    const result = convertMusicXmlToMnx(xml);
    const content = result.parts[0]!.measures[0]!.sequences![0]!.content as Array<{
      id?: string;
      slurs?: { target: string }[];
    }>;
    const ids = new Set(content.map((e) => e.id));
    for (const ev of content) for (const sl of ev.slurs ?? []) expect(ids.has(sl.target)).toBe(true);
  });

  it("preserves a caesura in a second <notations> block", () => {
    // A mid-measure caesura is commonly engraved alongside another
    // articulation, with the caesura placed in a SECOND <notations> block on
    // the same note (the first holds the accent). Reading only the first block
    // silently drops the caesura. (Rhapsody in Blue m486 P1.)
    const xml = wrapScore(
      `
      <note><pitch><step>C</step><octave>6</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>D</step><octave>6</octave></pitch><duration>1</duration><type>quarter</type>
        <notations><articulations><accent placement="above"/></articulations></notations>
        <notations><articulations><caesura>normal</caesura></articulations></notations>
      </note>
      <note><rest/><duration>2</duration><type>half</type></note>
    `,
    );
    const result = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });
    const content = result.parts[0]!.measures[0]!.sequences![0]!.content as Array<{
      markings?: { accent?: unknown; caesura?: Record<string, unknown> };
    }>;
    const ev = content[1]!;
    expect(ev.markings?.accent).toBeDefined();
    expect(ev.markings?.caesura).toBeDefined();
  });

  it("preserves a caesura without requiring vendor extensions", () => {
    // Native MNX caesura (schema v36) is no longer a Viritura-only
    // extension, so it must survive even with includeVendorExtensions unset.
    const xml = wrapScore(`
      <note><pitch><step>C</step><octave>6</octave></pitch><duration>1</duration><type>quarter</type>
        <notations><articulations><caesura/></articulations></notations>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml);
    const content = result.parts[0]!.measures[0]!.sequences![0]!.content as Array<{
      markings?: { caesura?: Record<string, unknown> };
    }>;
    expect(content[0]!.markings?.caesura).toBeDefined();
  });

  it.each([
    ["", {}],
    ["normal", {}],
    ["thick", { shape: "thick" }],
    ["short", { shape: "short" }],
    ["curved", { shape: "curved" }],
    ["single", { marks: 1 }],
  ])("maps <caesura>%s</caesura> to %j", (value, expected) => {
    const xml = wrapScore(`
      <note><pitch><step>C</step><octave>6</octave></pitch><duration>1</duration><type>quarter</type>
        <notations><articulations><caesura>${value}</caesura></articulations></notations>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml);
    const content = result.parts[0]!.measures[0]!.sequences![0]!.content as Array<{
      markings?: { caesura?: Record<string, unknown> };
    }>;
    expect(content[0]!.markings?.caesura).toEqual(expected);
  });

  it("converts dotted notes", () => {
    const xml = wrapScore(
      `
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>6</duration>
        <type>half</type>
        <dot/>
      </note>
      <note>
        <pitch><step>D</step><octave>4</octave></pitch>
        <duration>2</duration>
        <type>quarter</type>
      </note>
    `,
      { divisions: 2 },
    );

    const result = convertMusicXmlToMnx(xml);
    const content = result.parts[0]!.measures[0]!.sequences![0]!.content;
    expect((content[0]! as { duration: { base: string; dots: number } }).duration).toEqual({ base: "half", dots: 1 });
  });

  it("handles chords", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
      <note>
        <chord/>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
      <note>
        <chord/>
        <pitch><step>G</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);

    const result = convertMusicXmlToMnx(xml);
    const content = result.parts[0]!.measures[0]!.sequences![0]!.content;
    expect(content).toHaveLength(1);
    expect((content[0]! as { notes: unknown[] }).notes).toHaveLength(3);
  });

  it("handles dynamics", () => {
    const xml = wrapScore(`
      <direction>
        <direction-type>
          <dynamics><ff/></dynamics>
        </direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);

    const result = convertMusicXmlToMnx(xml);
    const measure = result.parts[0]!.measures[0]!;
    expect(measure.dynamics).toHaveLength(1);
    expect(measure.dynamics![0]!.value).toBe("ff");
  });

  it("dedupes identical dynamics and expressions from divisi voices", () => {
    // Divisi parts emit one <direction> per voice/layer, so the same dynamic
    // and word can appear twice at the same position. They must collapse to a
    // single entry rather than render overprinted.
    const xml = wrapScore(`
      <direction placement="above">
        <direction-type><dynamics><fff/></dynamics></direction-type>
      </direction>
      <direction placement="above">
        <direction-type><words>arco</words></direction-type>
      </direction>
      <direction placement="above">
        <direction-type><dynamics><fff/></dynamics></direction-type>
      </direction>
      <direction placement="above">
        <direction-type><words>arco</words></direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);

    const result = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });
    const measure = result.parts[0]!.measures[0]!;
    expect(measure.dynamics).toHaveLength(1);
    expect(measure.dynamics![0]!.value).toBe("fff");
    const exprs = measure.text!;
    expect(exprs).toHaveLength(1);
    expect(exprs[0]!.text).toEqual([{ text: "arco" }]);
  });

  it("keeps distinct expressions that share a position", () => {
    // Position-based dedupe once interpolated the chunk array into a string,
    // so every chunk became "[object Object]" and unrelated texts collapsed.
    const xml = wrapScore(`
      <direction placement="above">
        <direction-type><words>cresc.</words></direction-type>
      </direction>
      <direction placement="above">
        <direction-type><words>poco a poco</words></direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);

    const result = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });
    const measure = result.parts[0]!.measures[0]!;
    const exprs = measure.text!;
    expect(exprs.map((expr) => expr.text)).toEqual([[{ text: "cresc." }], [{ text: "poco a poco" }]]);
  });

  it("keeps same-worded direction-types that differ in formatting", () => {
    // In-direction dedupe exists because some exporters repeat an identical
    // <words> across direction-types. Identical prose with different styling
    // is not a duplicate, though, so both runs must survive.
    const xml = wrapScore(`
      <direction placement="above">
        <direction-type><words>sim.</words></direction-type>
        <direction-type><words font-style="italic">sim.</words></direction-type>
        <direction-type><words>sim.</words></direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);

    const result = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });
    const measure = result.parts[0]!.measures[0]!;
    const exprs = measure.text!;
    expect(exprs.map((expr) => expr.text)).toEqual([
      [{ text: "sim." }],
      [{ text: "sim.", _x: { viritura: { style: { fontStyle: "italic" } } } }],
    ]);
  });

  it("writes MNX formatted-text chunks for native positioned text", () => {
    // Inline formatting belongs under `_x.viritura` on native MNX chunks, and
    // glyph chunks need `type: "smufl"`; the vendor run shape fails the schema.
    const xml = wrapScore(`
      <direction placement="above">
        <direction-type>
          <words font-weight="bold">poco </words>
          <symbol color="#FF0000">dynamicPiano</symbol>
        </direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);

    const result = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });
    expect(result.parts[0]!.measures[0]!.text![0]!.text).toEqual([
      { text: "poco ", _x: { viritura: { style: { weight: "bold" } } } },
      { type: "smufl", glyphs: ["dynamicPiano"], _x: { viritura: { style: { color: "#ff0000" } } } },
    ]);
  });

  it("handles grace notes", () => {
    const xml = wrapScore(`
      <note>
        <grace/>
        <pitch><step>D</step><octave>5</octave></pitch>
        <type>eighth</type>
      </note>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);

    const result = convertMusicXmlToMnx(xml);
    const content = result.parts[0]!.measures[0]!.sequences![0]!.content;
    expect(content).toHaveLength(2);
    expect((content[0]! as { type: string }).type).toBe("grace");
  });

  it("groups grace notes carrying <chord/> into multi-note grace events", () => {
    const xml = wrapScore(`
      <note>
        <grace slash="yes"/>
        <pitch><step>E</step><octave>4</octave></pitch><type>16th</type>
      </note>
      <note>
        <grace slash="yes"/><chord/>
        <pitch><step>G</step><octave>4</octave></pitch><type>16th</type>
      </note>
      <note>
        <grace slash="yes"/>
        <pitch><step>F</step><octave>4</octave></pitch><type>16th</type>
      </note>
      <note>
        <grace slash="yes"/><chord/>
        <pitch><step>A</step><octave>4</octave></pitch><type>16th</type>
      </note>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type>
      </note>
    `);
    const content = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.sequences![0]!.content;
    const grace = content[0]! as { type: string; content: { notes?: unknown[] }[] };
    expect(grace.type).toBe("grace");
    // Two grace chords of two notes each, not four single notes.
    expect(grace.content).toHaveLength(2);
    expect(grace.content[0]!.notes).toHaveLength(2);
    expect(grace.content[1]!.notes).toHaveLength(2);
  });

  it("handles final barlines", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
      <barline location="right">
        <bar-style>light-heavy</bar-style>
      </barline>
    `);

    const result = convertMusicXmlToMnx(xml);
    expect(result.global.measures[0]!.barline).toEqual({ type: "final" });
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Tuplets
// ═══════════════════════════════════════════════════════════════════════

describe("convertMusicXmlToMnx — tuplets", () => {
  it("converts a basic triplet", () => {
    const xml = wrapScore(
      `
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>1</duration>
        <type>eighth</type>
        <time-modification>
          <actual-notes>3</actual-notes>
          <normal-notes>2</normal-notes>
          <normal-type>eighth</normal-type>
        </time-modification>
        <notations><tuplet type="start" bracket="yes"/></notations>
      </note>
      <note>
        <pitch><step>D</step><octave>4</octave></pitch>
        <duration>1</duration>
        <type>eighth</type>
        <time-modification>
          <actual-notes>3</actual-notes>
          <normal-notes>2</normal-notes>
          <normal-type>eighth</normal-type>
        </time-modification>
      </note>
      <note>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>1</duration>
        <type>eighth</type>
        <time-modification>
          <actual-notes>3</actual-notes>
          <normal-notes>2</normal-notes>
          <normal-type>eighth</normal-type>
        </time-modification>
        <notations><tuplet type="stop"/></notations>
      </note>
    `,
      { divisions: 2 },
    );

    const result = convertMusicXmlToMnx(xml);
    const content = result.parts[0]!.measures[0]!.sequences![0]!.content;
    expect(content).toHaveLength(1);

    const tuplet = content[0]! as {
      type: string;
      inner: { multiple: number; duration: { base: string } };
      outer: { multiple: number; duration: { base: string } };
      content: unknown[];
      bracket: string;
    };
    expect(tuplet.type).toBe("tuplet");
    expect(tuplet.inner.multiple).toBe(3);
    expect(tuplet.inner.duration.base).toBe("eighth");
    expect(tuplet.outer.multiple).toBe(2);
    expect(tuplet.outer.duration.base).toBe("eighth");
    expect(tuplet.content).toHaveLength(3);
    expect(tuplet.bracket).toBe("yes");
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Articulations
// ═══════════════════════════════════════════════════════════════════════

describe("convertMusicXmlToMnx — articulations", () => {
  it("converts staccato", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><articulations><staccato/></articulations></notations>
      </note>
    `);
    const event = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.sequences![0]!.content[0]! as {
      markings: { staccato: unknown };
    };
    expect(event.markings.staccato).toBeDefined();
  });

  it("converts accent", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><articulations><accent/></articulations></notations>
      </note>
    `);
    const event = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.sequences![0]!.content[0]! as {
      markings: { accent: unknown };
    };
    expect(event.markings.accent).toBeDefined();
  });

  it("converts tenuto", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><articulations><tenuto/></articulations></notations>
      </note>
    `);
    const event = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.sequences![0]!.content[0]! as {
      markings: { tenuto: unknown };
    };
    expect(event.markings.tenuto).toBeDefined();
  });

  it("converts strong-accent with direction", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><articulations><strong-accent type="up"/></articulations></notations>
      </note>
    `);
    const event = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.sequences![0]!.content[0]! as {
      markings: { strongAccent: { pointing: string } };
    };
    expect(event.markings.strongAccent).toEqual({ pointing: "up" });
  });

  it("converts multiple articulations on one note", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><articulations><staccato/><accent/></articulations></notations>
      </note>
    `);
    const event = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.sequences![0]!.content[0]! as {
      markings: { staccato: unknown; accent: unknown };
    };
    expect(event.markings.staccato).toBeDefined();
    expect(event.markings.accent).toBeDefined();
  });
});

describe("convertMusicXmlToMnx — note slide markings", () => {
  it("converts scoop, plop, falloff and doit to their originating chord notes without vendor extensions", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>1</duration><type>quarter</type>
        <notations><articulations><scoop/><staccato/></articulations></notations>
      </note>
      <note>
        <chord/><pitch><step>E</step><octave>4</octave></pitch>
        <duration>1</duration><type>quarter</type>
        <notations><articulations><plop/><falloff/></articulations></notations>
      </note>
      <note>
        <chord/><pitch><step>G</step><octave>4</octave></pitch>
        <duration>1</duration><type>quarter</type>
        <notations><articulations><doit/></articulations></notations>
      </note>
    `);
    const event = convertMusicXmlToMnx(xml, { includeVendorExtensions: false }).parts[0]!.measures[0]!.sequences![0]!
      .content[0]! as {
      notes: Array<{ markings?: { slideIn?: { type: string }; slideOut?: { type: string } } }>;
      markings?: { staccato?: unknown };
    };
    expect(event.notes.map((note) => note.markings)).toEqual([
      { slideIn: { type: "scoop" } },
      { slideIn: { type: "plop" }, slideOut: { type: "falloff" } },
      { slideOut: { type: "doit" } },
    ]);
    expect(event.markings?.staccato).toBeDefined();
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Fermata & Ornaments
// ═══════════════════════════════════════════════════════════════════════

describe("convertMusicXmlToMnx — fermata & ornaments", () => {
  it("converts upright fermata to native MNX (placement defaults)", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><fermata type="upright"/></notations>
      </note>
    `);
    const converted = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });
    expect(converted.global.measures[0]!._x?.viritura["fermatas"]).toMatchObject([
      { position: { fraction: [0, 1] }, multiplier: 2 },
    ]);
    expect(converted.parts[0]!.measures[0]!.sequences![0]!.content[0]).not.toHaveProperty("fermata");
  });

  it("converts inverted fermata to native MNX with placement=below", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><fermata type="inverted"/></notations>
      </note>
    `);
    const event = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.sequences![0]!.content[0]! as {
      markings: { fermata: { placement?: string } };
    };
    expect(event.fermata).toEqual({ placement: "below" });
  });

  it("converts trill-mark as vendor extension", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><ornaments><trill-mark/></ornaments></notations>
      </note>
    `);
    const event = convertMusicXmlToMnx(xml, { includeVendorExtensions: true }).parts[0]!.measures[0]!.sequences![0]!
      .content[0]! as { markings: { _x: { viritura: Record<string, unknown> } } };
    expect(event.markings._x.viritura["trill"]).toEqual({});
  });

  it("folds an <accidental-mark> sibling onto the trill (flat trill)", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>E</step><alter>-1</alter><octave>5</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations>
          <ornaments>
            <trill-mark/>
            <accidental-mark placement="above">flat</accidental-mark>
          </ornaments>
        </notations>
      </note>
    `);
    const event = convertMusicXmlToMnx(xml, { includeVendorExtensions: true }).parts[0]!.measures[0]!.sequences![0]!
      .content[0]! as { markings: { _x: { viritura: Record<string, unknown> } } };
    expect(event.markings._x.viritura["trill"]).toEqual({ accidental: -1 });
  });

  it("converts MusicXML ornament elements to Viritura ornament names", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><ornaments><mordent/><inverted-turn/></ornaments></notations>
      </note>
    `);
    const event = convertMusicXmlToMnx(xml, { includeVendorExtensions: true }).parts[0]!.measures[0]!.sequences![0]!
      .content[0]! as { markings: { _x: { viritura: Record<string, unknown> } } };
    expect(event.markings._x.viritura["ornaments"]).toEqual(["mordent", "invertedTurn"]);
  });

  it("converts MusicXML fingering to Viritura fingerings array", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><technical><fingering>2</fingering></technical></notations>
      </note>
    `);
    const event = convertMusicXmlToMnx(xml, { includeVendorExtensions: true }).parts[0]!.measures[0]!.sequences![0]!
      .content[0]! as { markings: { _x: { viritura: Record<string, unknown> } } };
    expect(event.markings._x.viritura["fingerings"]).toEqual([{ finger: 2 }]);
  });

  it("imports a chord arpeggio as a native note span without vendor extensions", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><arpeggiate/></notations>
      </note>
      <note>
        <chord/>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><arpeggiate/></notations>
      </note>
    `);
    const measure = convertMusicXmlToMnx(xml, { includeVendorExtensions: false }).parts[0]!.measures[0]!;
    const event = measure.sequences![0]!.content[0]!;
    expect(event).toHaveProperty("notes");
    if (!("notes" in event)) throw new Error("Missing chord notes");
    expect(measure.arpeggios).toEqual([
      { position: { fraction: [0, 1] }, span: { start: event.notes![0]!.id, end: event.notes![1]!.id } },
    ]);
  });

  it("carries the <arpeggiate> direction into the arpeggio marking", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
      <note>
        <chord/>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><arpeggiate direction="down"/></notations>
      </note>
    `);
    const measure = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!;
    expect(measure.arpeggios).toMatchObject([{ direction: "down", arrow: true }]);
  });

  it("converts non-arpeggiate to a standard MNX span on the chord event", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><non-arpeggiate/></notations>
      </note>
      <note>
        <chord/>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);

    const measure = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!;
    const event = measure.sequences![0]!.content[0]! as { id?: string };

    expect(measure.nonArpeggios).toEqual([
      { position: { fraction: [0, 1] }, span: { start: event.id, end: event.id } },
    ]);
  });

  it("converts paired MusicXML glissandos to the Viritura extension", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type>
        <notations><glissando type="start" number="1" line-type="wavy">gliss.</glissando></notations>
      </note>
      <note>
        <pitch><step>G</step><octave>5</octave></pitch><duration>2</duration><type>half</type>
        <notations><glissando type="stop" number="1"/></notations>
      </note>
    `);

    const content = convertMusicXmlToMnx(xml, { includeVendorExtensions: true }).parts[0]!.measures[0]!.sequences![0]!
      .content;
    const start = content[0]! as { _x?: { viritura: { glissandos?: unknown[] } } };
    const end = content[1]! as { id?: string };

    expect(start._x?.viritura.glissandos).toEqual([
      { target: end.id, kind: "glissando", style: "wavy", text: "gliss." },
    ]);
  });

  it("preserves MusicXML slide semantics as portamento", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type>
        <notations><slide type="start" number="1"/></notations>
      </note>
      <note>
        <pitch><step>G</step><octave>5</octave></pitch><duration>2</duration><type>half</type>
        <notations><slide type="stop" number="1"/></notations>
      </note>
    `);

    const content = convertMusicXmlToMnx(xml, { includeVendorExtensions: true }).parts[0]!.measures[0]!.sequences![0]!
      .content;
    const start = content[0]! as { _x?: { viritura: { glissandos?: unknown[] } } };
    const end = content[1]! as { id?: string };

    expect(start._x?.viritura.glissandos).toEqual([{ target: end.id, kind: "portamento" }]);
  });

  it("reports glissando loss when Viritura extensions are disabled", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type>
        <notations><glissando type="start" number="1"/></notations>
      </note>
      <note>
        <pitch><step>G</step><octave>5</octave></pitch><duration>2</duration><type>half</type>
        <notations><glissando type="stop" number="1"/></notations>
      </note>
    `);
    const diagnostics = new DiagnosticCollector();

    convertMusicXmlToMnx(xml, { diagnostics });

    expect(diagnostics.all().map((diagnostic) => diagnostic.code)).toContain("musicxml-glissando");
  });

  it("converts single tremolo as native MNX", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations><ornaments><tremolo type="single">3</tremolo></ornaments></notations>
      </note>
    `);
    const event = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.sequences![0]!.content[0]! as {
      markings: { tremolo: { marks: number } };
    };
    expect(event.markings.tremolo).toEqual({ marks: 3 });
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Tempo
// ═══════════════════════════════════════════════════════════════════════

describe("convertMusicXmlToMnx — tempo", () => {
  it("converts metronome tempo", () => {
    const xml = wrapScore(`
      <direction>
        <direction-type>
          <metronome>
            <beat-unit>quarter</beat-unit>
            <per-minute>120</per-minute>
          </metronome>
        </direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml);
    expect(result.global.measures[0]!.tempos![0]!.bpm).toBe(120);
    expect(result.global.measures[0]!.tempos![0]!.value).toEqual({ base: "quarter" });
  });

  it("preserves a fractional metronome per-minute value", () => {
    const xml = wrapScore(`
      <direction>
        <direction-type>
          <metronome>
            <beat-unit>quarter</beat-unit>
            <per-minute>116.5</per-minute>
          </metronome>
        </direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml);
    expect(result.global.measures[0]!.tempos![0]!.bpm).toBe(116.5);
  });

  it("converts tempo from sound element", () => {
    const xml = wrapScore(`
      <direction>
        <direction-type><words>Allegro</words></direction-type>
        <sound tempo="132"/>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml);
    expect(result.global.measures[0]!.tempos![0]!.bpm).toBe(132);
  });

  it("preserves a fractional tempo from a sound element", () => {
    const xml = wrapScore(`
      <direction>
        <direction-type><words>Moderato</words></direction-type>
        <sound tempo="116.5"/>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml);
    expect(result.global.measures[0]!.tempos![0]!.bpm).toBe(116.5);
  });

  it("converts bare <sound tempo> directly under <measure>", () => {
    // Some exporters emit a bare `<sound tempo="…"/>` as a direct child of
    // `<measure>` (not wrapped in `<direction>`). It must still apply tempo.
    const xml = wrapScore(`
      <sound tempo="92"/>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml);
    expect(result.global.measures[0]!.tempos![0]!.bpm).toBe(92);
    expect(result.global.measures[0]!.tempos![0]!.value).toEqual({ base: "quarter" });
  });

  it("converts dotted beat-unit tempo", () => {
    const xml = wrapScore(`
      <direction>
        <direction-type>
          <metronome>
            <beat-unit>quarter</beat-unit>
            <beat-unit-dot/>
            <per-minute>80</per-minute>
          </metronome>
        </direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml);
    expect(result.global.measures[0]!.tempos![0]!.bpm).toBe(80);
    expect(result.global.measures[0]!.tempos![0]!.value).toEqual({ base: "quarter", dots: 1 });
  });

  it("attaches tempo-text directive to the measure tempo (vendor ext)", () => {
    // Tempo value (bare <sound tempo>) and its textual description
    // (<direction directive="yes"><words>) arrive as separate elements; the
    // text must ride along on the tempo as `_x.viritura.text`.
    const xml = wrapScore(`
      <sound tempo="80"/>
      <direction placement="above" directive="yes">
        <direction-type><words>Molto moderato</words></direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });
    const tempo = result.global.measures[0]!.tempos![0]!;
    expect(tempo.bpm).toBe(80);
    expect(tempo._x).toEqual({ viritura: { text: [{ text: "Molto moderato" }] } });
    // The directive text must NOT also be emitted as a staff text expression.
    const measure = result.parts[0]!.measures[0]!;
    expect(measure.text).toBeUndefined();
  });

  it("omits tempo-text directive when vendor extensions are disabled", () => {
    const xml = wrapScore(`
      <sound tempo="80"/>
      <direction placement="above" directive="yes">
        <direction-type><words>Molto moderato</words></direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml);
    expect(result.global.measures[0]!.tempos![0]!._x).toBeUndefined();
  });

  it("hides the metronome mark when tempo text is present and the flag is on", () => {
    // A written tempo text plus a numeric metronome mark. With the
    // hide-metronome option on, the bpm stays for playback but the engraved
    // metronome mark is suppressed (`showMetronomeMark: false`), leaving the
    // text alone — the convention for text-only repertoire.
    const xml = wrapScore(`
      <direction placement="above" directive="yes">
        <direction-type><words>Molto moderato</words></direction-type>
        <direction-type>
          <metronome>
            <beat-unit>quarter</beat-unit>
            <per-minute>80</per-minute>
          </metronome>
        </direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml, {
      includeVendorExtensions: true,
      hideMetronomeWhenTempoText: true,
    });
    const tempo = result.global.measures[0]!.tempos![0]!;
    expect(tempo.bpm).toBe(80);
    expect(tempo._x).toEqual({
      viritura: { text: [{ text: "Molto moderato" }], showMetronomeMark: false },
    });
  });

  it("keeps the metronome mark when tempo text is present but the flag is off", () => {
    const xml = wrapScore(`
      <direction placement="above" directive="yes">
        <direction-type><words>Molto moderato</words></direction-type>
        <direction-type>
          <metronome>
            <beat-unit>quarter</beat-unit>
            <per-minute>80</per-minute>
          </metronome>
        </direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });
    const tempo = result.global.measures[0]!.tempos![0]!;
    expect(tempo.bpm).toBe(80);
    expect(tempo._x).toEqual({ viritura: { text: [{ text: "Molto moderato" }] } });
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Rehearsal marks
// ═══════════════════════════════════════════════════════════════════════

describe("convertMusicXmlToMnx — rehearsal marks", () => {
  it("trims surrounding whitespace from rehearsal mark text", () => {
    const xml = wrapScore(`
      <direction placement="above">
        <direction-type><rehearsal enclosure="rectangle">1  </rehearsal></direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });
    const global = result.global.measures[0]! as unknown as Record<string, unknown>;
    const ext = global._x as { viritura?: Record<string, unknown> } | undefined;
    expect(ext?.viritura?.["rehearsalMark"]).toEqual({ text: [{ text: "1" }] });
  });
});

describe("convertMusicXmlToMnx — lyrics", () => {
  it("does not suppress another part's inferred extenders when one part uses explicit extenders", () => {
    const xml = wrapScore(`
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type>
        <lyric><text>Ah</text><extend type="start"/></lyric></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>half</type>
        <lyric><extend type="stop"/></lyric></note>
    `)
      .replace("</part-list>", '<score-part id="P2"><part-name>Other</part-name></score-part></part-list>')
      .replace(
        "</score-partwise>",
        `<part id="P2"><measure number="1">
          <attributes><divisions>1</divisions></attributes>
          <note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><type>half</type>
            <lyric><text>Oh</text></lyric></note>
          <note><pitch><step>F</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
        </measure></part></score-partwise>`,
      );
    const result = convertMusicXmlToMnx(xml);
    expect(result.parts).toHaveLength(2);
    expect(result.mnx.support?.useLyricExtenders).toBeUndefined();
  });

  it("keeps inference enabled when explicit extenders are mixed with ordinary lyrics", () => {
    const result = convertMusicXmlToMnx(
      wrapScore(`
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type>
        <lyric number="1"><text>Ah</text><extend/></lyric>
        <lyric number="2"><text>La</text></lyric></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type>
        <lyric number="1"><extend type="continue"/></lyric></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><type>half</type>
        <lyric number="1"><extend type="stop"/></lyric></note>
    `),
    );
    const content = result.parts[0]!.measures[0]!.sequences![0]!.content;
    const source = content[0]!;
    const target = content[2]!;
    if (source.type !== undefined || target.type !== undefined) throw new Error("Expected events");
    expect(source.lyrics?.lines?.["line-1"]?.extender).toEqual({ show: true, target: target.id });
    expect(result.mnx.support?.useLyricExtenders).toBeUndefined();
    expect(content[1]).not.toHaveProperty("lyrics");
    expect(target).not.toHaveProperty("lyrics");
  });

  it("pairs MusicXML extender start/continue/stop across measure boundaries", () => {
    const first = `
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration><type>whole</type>
        <lyric number="1"><text>Ah</text><extend type="start"/></lyric>
      </note>`;
    const second = `
      <note>
        <pitch><step>D</step><octave>4</octave></pitch>
        <duration>2</duration><type>half</type>
        <lyric number="1"><extend type="continue"/></lyric>
      </note>
      <note>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>2</duration><type>half</type>
        <lyric number="1"><extend type="stop"/></lyric>
      </note>`;
    const xml = wrapScore(first).replace(
      "</measure>\n  </part>",
      `</measure><measure number="2">${second}</measure>
  </part>`,
    );
    const result = convertMusicXmlToMnx(xml);
    const source = result.parts[0]!.measures[0]!.sequences![0]!.content[0]! as {
      id: string;
      lyrics: { lines: Record<string, { extender?: { show?: boolean; target?: string } }> };
    };
    const target = result.parts[0]!.measures[1]!.sequences![0]!.content[1]! as { id: string };
    expect(source.lyrics.lines["line-1"]!.extender).toEqual({ show: true, target: target.id });
    expect(result.mnx.support?.useLyricExtenders).toBe(true);
  });

  it("converts single-verse lyrics", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>1</duration>
        <type>quarter</type>
        <lyric number="1"><syllabic>single</syllabic><text>Hel</text></lyric>
      </note>
      <note>
        <pitch><step>D</step><octave>4</octave></pitch>
        <duration>1</duration>
        <type>quarter</type>
        <lyric number="1"><syllabic>single</syllabic><text>lo</text></lyric>
      </note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
    `);

    const result = convertMusicXmlToMnx(xml);
    const content = result.parts[0]!.measures[0]!.sequences![0]!.content;
    const ev0 = content[0]! as { lyrics: { lines: Record<string, { text: string }> } };
    expect(ev0.lyrics.lines["line-1"]!.text).toBe("Hel");
    expect(result.global.lyrics).toBeDefined();
    expect(result.global.lyrics!.lineOrder).toContain("line-1");
    expect(result.mnx.support?.useLyricExtenders).toBeUndefined();
  });

  it("preserves consistent lyric names and inherited language metadata", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>1</duration>
        <type>quarter</type>
        <lyric number="2" name="Translation"><text xml:lang="qaa-Qaaa-QM-x-studio">Bonjour</text></lyric>
      </note>
      <note>
        <pitch><step>D</step><octave>4</octave></pitch>
        <duration>1</duration>
        <type>quarter</type>
        <lyric number="2" name="Translation"><text xml:lang="qaa-Qaaa-QM-x-studio">monde</text></lyric>
      </note>
    `);

    const result = convertMusicXmlToMnx(xml);

    expect(result.global.lyrics?.lineMetadata?.["line-2"]).toEqual({
      label: "Translation",
      lang: "qaa-Qaaa-QM-x-studio",
    });
  });

  it("includes lyric lines found inside tuplets in global order", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type>
        <time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>eighth</normal-type></time-modification>
        <notations><tuplet type="start"/></notations>
        <lyric number="3"><text>Tuplet</text></lyric>
      </note>
      <note>
        <pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type>
        <time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>eighth</normal-type></time-modification>
      </note>
      <note>
        <pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type>
        <time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>eighth</normal-type></time-modification>
        <notations><tuplet type="stop"/></notations>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml);
    expect(result.global.lyrics?.lineOrder).toEqual(["line-3"]);
    expect(() => parseMnx(result)).not.toThrow();
  });

  it("converts syllabic begin/end types", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>2</duration>
        <type>half</type>
        <lyric number="1"><syllabic>begin</syllabic><text>Hel</text></lyric>
      </note>
      <note>
        <pitch><step>D</step><octave>4</octave></pitch>
        <duration>2</duration>
        <type>half</type>
        <lyric number="1"><syllabic>end</syllabic><text>lo</text></lyric>
      </note>
    `);

    const result = convertMusicXmlToMnx(xml);
    const content = result.parts[0]!.measures[0]!.sequences![0]!.content;
    const ev0 = content[0]! as { lyrics: { lines: Record<string, { type: string }> } };
    expect(ev0.lyrics.lines["line-1"]!.type).toBe("start");
    const ev1 = content[1]! as { lyrics: { lines: Record<string, { type: string }> } };
    expect(ev1.lyrics.lines["line-1"]!.type).toBe("end");
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Repeats, endings, navigation
// ═══════════════════════════════════════════════════════════════════════

describe("convertMusicXmlToMnx — repeats", () => {
  it("converts repeat barlines", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>T</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <barline location="left"><repeat direction="forward"/></barline>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      <barline location="right"><repeat direction="backward"/></barline>
    </measure>
  </part>
</score-partwise>`;
    const result = convertMusicXmlToMnx(xml);
    expect(result.global.measures[0]!.repeatStart).toBeDefined();
    expect(result.global.measures[0]!.repeatEnd).toBeDefined();
  });

  it("converts volta endings", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>T</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <barline location="left"><ending number="1" type="start"/></barline>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      <barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline>
    </measure>
    <measure number="2">
      <barline location="left"><ending number="2" type="start"/></barline>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      <barline location="right"><ending number="2" type="stop"/></barline>
    </measure>
  </part>
</score-partwise>`;
    const result = convertMusicXmlToMnx(xml);
    expect(result.global.measures[0]!.ending!.numbers).toContain(1);
    expect(result.global.measures[0]!.ending!.duration).toBe(1);
    expect(result.global.measures[1]!.ending!.numbers).toContain(2);
  });
});

describe("convertMusicXmlToMnx — navigation", () => {
  it("converts segno", () => {
    const xml = wrapScore(`
      <direction><direction-type><segno/></direction-type></direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    `);
    expect(convertMusicXmlToMnx(xml).global.measures[0]!.segno).toBeDefined();
  });

  it("converts native coda without creating a segno", () => {
    const xml = wrapScore(`
      <direction><direction-type><coda smufl="codaSquare" color="#CC0000"/></direction-type></direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    `);

    const measure = convertMusicXmlToMnx(xml).global.measures[0]!;

    expect(measure.coda).toEqual({
      location: { fraction: [0, 1] },
      glyph: "codaSquare",
      color: "#cc0000",
    });
    expect(measure.segno).toBeUndefined();
  });

  it("preserves coda when Viritura extensions are disabled", () => {
    const xml = wrapScore(`
      <direction><direction-type><coda/></direction-type></direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    `);
    const diagnostics = new DiagnosticCollector();

    const result = convertMusicXmlToMnx(xml, { diagnostics });

    expect(result.global.measures[0]!.coda).toEqual({ location: { fraction: [0, 1] } });
    expect(diagnostics.all().map((diagnostic) => diagnostic.code)).not.toContain("musicxml-coda");
  });

  it("converts fine", () => {
    const xml = wrapScore(`
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      <direction><direction-type><words>Fine</words></direction-type><sound fine="yes"/></direction>
    `);
    expect(convertMusicXmlToMnx(xml).global.measures[0]!.fine).toBeDefined();
  });

  it("converts D.C. al Fine", () => {
    const xml = wrapScore(`
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      <direction><direction-type><words>D.C. al Fine</words></direction-type><sound dacapo="yes"/></direction>
    `);
    const result = convertMusicXmlToMnx(xml);
    expect(result.global.measures[0]!.jump!.type).toBe("dcAlFine");
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Forward (time skip) → space
// ═══════════════════════════════════════════════════════════════════════

describe("convertMusicXmlToMnx — forward skips", () => {
  it("converts a <forward>-only measure into a space sequence (not a bare measure)", () => {
    // A bar whose entire content is a <forward> skip (no note/rest) is legal
    // MusicXML — e.g. an unpitched cue staff that rests for the bar. The MNX
    // analogue is a `space` element, so the measure must still carry sequences.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Cue</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>16</duration>
        <type>whole</type>
      </note>
    </measure>
    <measure number="2">
      <forward><duration>16</duration></forward>
    </measure>
  </part>
</score-partwise>`;

    const result = convertMusicXmlToMnx(xml);
    const measure2 = result.parts[0]!.measures[1]!;
    expect(measure2.sequences).toHaveLength(1);

    const space = measure2.sequences![0]!.content[0]! as { type: string; duration: [number, number] };
    expect(space.type).toBe("space");
    // 16 divisions / (4 divisions per quarter × 4) = a whole note → 1/1.
    expect(space.duration).toEqual([1, 1]);
  });

  it("drops a phantom space-only voice when a real voice coexists in the bar", () => {
    // A backup+forward idiom can leave a second voice holding only a `space`
    // placeholder (no real notes). When a real voice fills the bar, the
    // phantom voice must be dropped rather than emitted as an empty slot.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><voice>1</voice><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><type>whole</type></note>
      <backup><duration>16</duration></backup>
      <forward><voice>2</voice><duration>4</duration></forward>
    </measure>
  </part>
</score-partwise>`;
    const result = convertMusicXmlToMnx(xml);
    const sequences = result.parts[0]!.measures[0]!.sequences!;
    // Only the real voice survives; the space-only voice 2 is dropped.
    expect(sequences).toHaveLength(1);
    expect(sequences[0]!.content.every((c) => !("type" in c && c.type === "space"))).toBe(true);
  });

  it("emits a space for a mid-measure forward gap", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>1</duration>
        <type>quarter</type>
      </note>
      <forward><duration>1</duration></forward>
      <note>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>1</duration>
        <type>quarter</type>
      </note>
    `);

    const content = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.sequences![0]!.content;
    const space = content.find((c) => "type" in c && (c as { type?: string }).type === "space") as
      { type: string; duration: [number, number] } | undefined;
    expect(space).toBeDefined();
    // 1 division / (1 division per quarter × 4) = a quarter note → 1/4.
    expect(space!.duration).toEqual([1, 4]);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Wholly empty measures (implicit filler / tacet bars)
// ═══════════════════════════════════════════════════════════════════════

describe("convertMusicXmlToMnx — wholly empty measures", () => {
  it("emits sequences: [] for a measure with no notes, rests, or forwards", () => {
    // Some exporters (e.g. ScanScore) leave a tacet bar with no explicit
    // <note>/<forward> content at all, relying on the notation app to supply
    // an implicit full-measure rest. `sequences` is required by the MNX
    // schema, so the measure must still carry `sequences: []` rather than
    // omitting the field — the absence of events is real silence, not
    // missing data, and whether it renders as a full-measure rest glyph is an
    // engraving concern, not something the importer should decide.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Test</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
    </measure>
    <measure number="2">
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>16</duration>
        <type>whole</type>
      </note>
    </measure>
  </part>
</score-partwise>`;

    const result = convertMusicXmlToMnx(xml);
    expect(result.parts[0]!.measures[0]!.sequences).toEqual([]);
  });
});

describe("convertMusicXmlToMnx — full-measure rests", () => {
  it.each([
    ["5/4", "<beats>5</beats><beat-type>4</beat-type>", 5],
    ["6/8", "<beats>6</beats><beat-type>8</beat-type>", 3],
  ])("preserves a %s bar rest independently of its visual duration", (_meter, time, beats) => {
    const xml = wrapScore(`<note><rest measure="yes"/><duration>${beats}</duration></note>`, { time });
    const result = convertMusicXmlToMnx(xml);
    const sequence = result.parts[0]!.measures[0]!.sequences![0]!;

    expect(sequence).toMatchObject({ content: [], fullMeasure: { visualDuration: { base: "whole" } } });
    const parsed = parseMnx(result);
    expect(collectScoreEventSpans(parsed)[0]![0]!.duration).toBe(beats);
  });

  it("preserves an explicit visual value, position and fermata alongside another staff", () => {
    const xml = wrapScore(
      `<note><rest measure="yes"><display-step>D</display-step><display-octave>5</display-octave></rest>
         <duration>5</duration><voice>1</voice><type>half</type><staff>1</staff>
         <notations><fermata>square</fermata></notations></note>
       <backup><duration>5</duration></backup>
       <note><pitch><step>C</step><octave>3</octave></pitch><duration>5</duration><voice>2</voice><staff>2</staff></note>`,
      { staves: 2, time: "<beats>5</beats><beat-type>4</beat-type>" },
    );
    const sequences = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.sequences!;

    expect(sequences).toHaveLength(2);
    expect(sequences[0]).toMatchObject({
      staff: 1,
      content: [],
      fullMeasure: { visualDuration: { base: "half" }, staffPosition: 2, fermata: { symbol: "square" } },
    });
    expect(sequences[1]).toMatchObject({ staff: 2, content: [{ notes: [{ pitch: { step: "C", octave: 3 } }] }] });
  });

  it("consolidates a full-measure fermata without keeping a duplicate local fermata", () => {
    const xml = wrapScore(`<note><rest measure="yes"/><duration>4</duration><notations><fermata/></notations></note>`);
    const result = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });

    expect(result.parts[0]!.measures[0]!.sequences![0]!.fullMeasure).not.toHaveProperty("fermata");
    expect(result.global.measures[0]!._x).toMatchObject({
      viritura: { fermatas: [{ position: { fraction: [0, 1] } }] },
    });
    expect(parseMnx(result).global.measures[0]!.fermatas).toHaveLength(1);
  });

  it("keeps a full-measure fermata local when another part sounds without it", () => {
    const xml = `<score-partwise version="4.0">
      <part-list><score-part id="P1"><part-name>Flute</part-name></score-part>
        <score-part id="P2"><part-name>Oboe</part-name></score-part></part-list>
      <part id="P1"><measure number="1">
        <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
        <note><rest measure="yes"/><duration>4</duration><notations><fermata/></notations></note>
      </measure></part>
      <part id="P2"><measure number="1">
        <attributes><divisions>1</divisions></attributes>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      </measure></part>
    </score-partwise>`;
    const result = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });

    expect(result.parts[0]!.measures[0]!.sequences![0]!.fullMeasure?.fermata).toMatchObject({
      _x: { viritura: { localOnly: true } },
    });
    expect(parseMnx(result).parts[0]!.measures[0]!.sequences[0]!.fullMeasure?.fermata).toBeDefined();
  });

  it("preserves the written duration of an all-rest pickup", () => {
    const xml = wrapScore(`<note><rest measure="yes"/><duration>1</duration></note>`).replace(
      '<measure number="1">',
      '<measure number="0">',
    );
    const diagnostics = new DiagnosticCollector();
    const result = convertMusicXmlToMnx(xml, { diagnostics });
    const sequence = result.parts[0]!.measures[0]!.sequences![0]!;

    expect(sequence.fullMeasure).toBeUndefined();
    expect(sequence.content).toMatchObject([{ duration: { base: "quarter" }, rest: {} }]);
    expect(collectScoreEventSpans(parseMnx(result))[0]![0]!.duration).toBe(1);
    expect(diagnostics.all()).toContainEqual(expect.objectContaining({ code: "musicxml-full-measure-rest" }));
  });

  it("retains an ordinary rest and reports the limitation when vendor extensions are disabled", () => {
    const xml = wrapScore(`
      <note><rest measure="yes"/><duration>4</duration>
        <notations><articulations><caesura>short</caesura></articulations></notations>
      </note>
    `);
    const diagnostics = new DiagnosticCollector();
    const result = convertMusicXmlToMnx(xml, { includeVendorExtensions: false, diagnostics });
    const sequence = result.parts[0]!.measures[0]!.sequences![0]!;

    expect(sequence.fullMeasure).toBeUndefined();
    expect(sequence.content).toMatchObject([{ rest: {}, markings: { caesura: { shape: "short" } } }]);
    expect(result.global.measures[0]).not.toHaveProperty("caesura");
    expect(diagnostics.all()).toContainEqual(expect.objectContaining({ code: "musicxml-full-measure-rest" }));
  });

  it("retains a rest's local caesura on a full-measure rest with vendor extensions", () => {
    const xml = wrapScore(
      `
      <note><rest measure="yes"/><duration>3.5</duration>
        <notations><articulations><caesura>short</caesura></articulations></notations>
      </note>
    `,
      { time: "<beats>7</beats><beat-type>8</beat-type>" },
    );
    const diagnostics = new DiagnosticCollector();
    const result = convertMusicXmlToMnx(xml, { includeVendorExtensions: true, diagnostics });
    const sequence = result.parts[0]!.measures[0]!.sequences![0]!;

    expect(sequence).toMatchObject({
      content: [],
      fullMeasure: { _x: { viritura: { caesura: { shape: "short" } } } },
    });
    expect(result.global.measures[0]).not.toHaveProperty("caesura");
    expect(diagnostics.all()).not.toContainEqual(expect.objectContaining({ code: "musicxml-full-measure-rest" }));
    expect(parseMnx(result).parts[0]!.measures[0]!.sequences[0]!.fullMeasure?.caesura).toEqual({ style: "short" });
  });

  it("retains a full-measure rest that is a slur endpoint", () => {
    const xml = `<score-partwise version="4.0">
      <part-list><score-part id="P1"><part-name>Flute</part-name></score-part></part-list>
      <part id="P1">
        <measure number="1">
          <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
          <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type>
            <notations><slur type="start"/></notations></note>
        </measure>
        <measure number="2">
          <note><rest measure="yes"/><duration>4</duration><notations><slur type="stop"/></notations></note>
        </measure>
      </part>
    </score-partwise>`;
    const diagnostics = new DiagnosticCollector();
    const result = convertMusicXmlToMnx(xml, { diagnostics });
    const start = result.parts[0]!.measures[0]!.sequences![0]!.content[0]!;
    const endSequence = result.parts[0]!.measures[1]!.sequences![0]!;
    const end = endSequence.content[0]!;

    expect(start.type).toBeUndefined();
    expect(end.type).toBeUndefined();
    if (start.type !== undefined || end.type !== undefined) throw new Error("Expected ordinary events.");
    expect(endSequence.fullMeasure).toBeUndefined();
    expect(end.rest).toEqual({});
    expect(start.slurs?.[0]?.target).toBe(end.id);
    expect(diagnostics.all()).toContainEqual(expect.objectContaining({ code: "musicxml-full-measure-rest" }));
  });

  it("keeps ordinary rests and warns rather than discarding other content in a conflicting voice", () => {
    const xml = wrapScore(
      `<note><rest/><duration>1</duration><type>quarter</type></note>
       <note><rest measure="yes"/><duration>3</duration><type>half</type><dot/></note>`,
    );
    const diagnostics = new DiagnosticCollector();
    const sequence = convertMusicXmlToMnx(xml, { diagnostics }).parts[0]!.measures[0]!.sequences![0]!;

    expect(sequence.fullMeasure).toBeUndefined();
    expect(sequence.content).toMatchObject([
      { rest: {}, duration: { base: "quarter" } },
      { rest: {}, duration: { base: "half", dots: 1 } },
    ]);
    expect(diagnostics.all()).toContainEqual(expect.objectContaining({ code: "musicxml-full-measure-rest" }));
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Multi-staff, transposition, beams
// ═══════════════════════════════════════════════════════════════════════

describe("convertMusicXmlToMnx — multi-staff", () => {
  it("handles piano grand staff", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions><key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type><voice>1</voice><staff>1</staff></note>
      <backup><duration>4</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><type>whole</type><voice>2</voice><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
    const result = convertMusicXmlToMnx(xml);
    expect(result.parts[0]!.staves).toBe(2);
    expect(result.parts[0]!.measures[0]!.clefs).toHaveLength(2);
    const layout = result.layouts![0]!;
    const group = layout.content[0]! as { type: string; symbol: string };
    expect(group.type).toBe("group");
    expect(group.symbol).toBe("brace");
  });

  it("prunes declared staves that no note uses (divisi ossia staff)", () => {
    // A part can declare `<staves>2</staves>` (e.g. for string divisi) while
    // writing every voice on staff 1, leaving an empty ossia staff. The
    // converter should clamp to the staves actually used.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Violin I</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions><key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><voice>1</voice><staff>1</staff></note>
      <backup><duration>4</duration></backup>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>whole</type><voice>2</voice><staff>1</staff></note>
    </measure>
  </part>
</score-partwise>`;
    const result = convertMusicXmlToMnx(xml);
    expect(result.parts[0]!.staves).toBeUndefined();
  });
});

describe("convertMusicXmlToMnx — multimeasure rests", () => {
  // Two parts: P1 always has a whole note; P2's content varies per test.
  function twoPartScore(p2Measures: string[], p1AttrsByMeasure: Record<number, string> = {}): string {
    const wholeNote = `<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`;
    const wholeRest = `<note><rest measure="yes"/><duration>4</duration><type>whole</type></note>`;
    const baseAttrs = `<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`;
    const p1 = p2Measures
      .map(
        (_, i) =>
          `<measure number="${i + 1}">${i === 0 ? baseAttrs : (p1AttrsByMeasure[i] ?? "")}${wholeNote}</measure>`,
      )
      .join("");
    const p2 = p2Measures
      .map((m, i) => `<measure number="${i + 1}">${i === 0 ? baseAttrs : ""}${m === "rest" ? wholeRest : m}</measure>`)
      .join("");
    return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Flute</part-name></score-part>
    <score-part id="P2"><part-name>Oboe</part-name></score-part>
  </part-list>
  <part id="P1">${p1}</part>
  <part id="P2">${p2}</part>
</score-partwise>`;
  }

  it("collapses a run of empty measures in a player part", () => {
    const xml = twoPartScore(["rest", "rest", "rest", "rest"]);
    const result = convertMusicXmlToMnx(xml);
    const p2Score = result.scores!.find((s) => s.layout === "part-P2")!;
    expect(p2Score.multimeasureRests).toEqual([{ start: result.global.measures[0]!.id, duration: 4 }]);
  });

  it("does not consolidate the full score", () => {
    const xml = twoPartScore(["rest", "rest", "rest", "rest"]);
    const result = convertMusicXmlToMnx(xml);
    const full = result.scores!.find((s) => s.layout === "full-score")!;
    expect(full.multimeasureRests).toBeUndefined();
  });

  it("breaks the run at a key change", () => {
    // Key change at measure 3 (driven by P1) must split the rest run.
    const xml = twoPartScore(["rest", "rest", "rest", "rest"], {
      2: `<attributes><key><fifths>2</fifths></key></attributes>`,
    });
    const result = convertMusicXmlToMnx(xml);
    const p2Score = result.scores!.find((s) => s.layout === "part-P2")!;
    expect(p2Score.multimeasureRests).toEqual([
      { start: result.global.measures[0]!.id, duration: 2 },
      { start: result.global.measures[2]!.id, duration: 2 },
    ]);
  });

  it("does not emit a multimeasure rest for a single empty measure", () => {
    const xml = twoPartScore([
      "rest",
      `<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`,
    ]);
    const result = convertMusicXmlToMnx(xml);
    const p2Score = result.scores!.find((s) => s.layout === "part-P2")!;
    expect(p2Score.multimeasureRests).toBeUndefined();
  });
});

describe("convertMusicXmlToMnx — transposition", () => {
  it.each([
    ["Clarinet in Bb 1", "wind.reed.clarinet.bflat", -1, -2, 0, "G"],
    ["Trumpet in Bb 1", "brass.trumpet.bflat", -1, -2, 0, "G"],
    ["Horn in F 1 &amp; 3", "brass.french-horn", -4, -7, 0, "G"],
    ["Baritone Saxophone", "wind.reed.saxophone.baritone", -5, -9, -1, "F"],
  ])(
    "imports concert-score %s without transposing sounding notes twice",
    (name, sound, diatonic, chromatic, octave, sign) => {
      const xml = `<score-partwise version="4.0">
      <defaults><concert-score/></defaults>
      <part-list><score-part id="P1"><part-name>${name}</part-name>
        <score-instrument id="I1"><instrument-name>Instrument</instrument-name>
          <instrument-sound>${sound}</instrument-sound></score-instrument>
      </score-part></part-list>
      <part id="P1"><measure number="1"><attributes>
        <divisions>1</divisions><key><fifths>-4</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>${sign}</sign><line>${sign === "F" ? 4 : 2}</line></clef>
        <for-part><part-transpose><diatonic>${diatonic}</diatonic><chromatic>${chromatic}</chromatic>
          <octave-change>${octave}</octave-change></part-transpose></for-part>
      </attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      </measure></part>
    </score-partwise>`;
      const result = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });
      expect(result.parts[0]!.transposition).toEqual({
        interval: { halfSteps: -(chromatic + 12 * octave), staffDistance: -(diatonic + 7 * octave) },
      });
      expect(result.parts[0]!._x?.viritura["instrumentId"]).toBe(sound);
      expect(result.parts[0]!.measures[0]!.sequences![0]!.content[0]).toMatchObject({
        notes: [{ pitch: { step: "C", octave: 4 } }],
      });
      expect(result.parts[0]!.measures[0]!.clefs![0]!.clef.sign).toBe(sign);
      expect(result.global.measures[0]!.key).toEqual({ fifths: -4 });
      expect(result.scores![0]!.useWritten).toBeUndefined();
      expect(convertMusicXmlToMnx(xml).parts[0]!._x).toBeUndefined();
    },
  );

  it("keeps source octave transposition separate from concert-score part transposition", () => {
    const xml = `<score-partwise version="4.0">
      <defaults><concert-score/></defaults>
      <part-list><score-part id="P1"><part-name>Bass Clarinet</part-name></score-part></part-list>
      <part id="P1"><measure number="1"><attributes>
        <divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
        <transpose><diatonic>0</diatonic><chromatic>0</chromatic><octave-change>-1</octave-change></transpose>
        <for-part><part-transpose><diatonic>-1</diatonic><chromatic>-2</chromatic>
          <octave-change>-1</octave-change></part-transpose></for-part>
      </attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      </measure></part>
    </score-partwise>`;
    const result = convertMusicXmlToMnx(xml);
    expect(result.parts[0]!.transposition).toEqual({ interval: { halfSteps: 14, staffDistance: 8 } });
    expect(result.parts[0]!.measures[0]!.sequences![0]!.content[0]).toMatchObject({
      notes: [{ pitch: { step: "C", octave: 3 } }],
    });
  });

  describe("MuseScore concert-score octave clefs", () => {
    const MUSESCORE =
      "<identification><encoding><software>MuseScore Studio 4.6.3</software></encoding></identification>";

    function concertScore(sound: string, measures: string[], identification = MUSESCORE): string {
      return `<score-partwise version="4.0">
        ${identification}
        <defaults><concert-score/></defaults>
        <part-list><score-part id="P1"><part-name>Part</part-name>
          <score-instrument id="P1-I1"><instrument-name>Part</instrument-name>
            <instrument-sound>${sound}</instrument-sound></score-instrument>
        </score-part></part-list>
        <part id="P1">${measures.map((content, i) => `<measure number="${i + 1}">${content}</measure>`).join("")}</part>
      </score-partwise>`;
    }

    function attributes(content: string): string {
      return `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>${content}</attributes>`;
    }

    function partTranspose(diatonic: number, chromatic: number, octave: number): string {
      return `<for-part><part-transpose><diatonic>${diatonic}</diatonic><chromatic>${chromatic}</chromatic>
        <octave-change>${octave}</octave-change></part-transpose></for-part>`;
    }

    function clef(sign: string, line: number, octave = 0, staff?: number): string {
      const number = staff === undefined ? "" : ` number="${staff}"`;
      const octaveChange = octave === 0 ? "" : `<clef-octave-change>${octave}</clef-octave-change>`;
      return `<clef${number}><sign>${sign}</sign><line>${line}</line>${octaveChange}</clef>`;
    }

    function wholeNote(step: string, octave: number, staff = 1): string {
      return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration>
        <type>whole</type><staff>${staff}</staff></note>`;
    }

    function clefs(xml: string) {
      return convertMusicXmlToMnx(xml).parts[0]!.measures.map((measure) => measure.clefs?.map(({ clef }) => clef));
    }

    it.each([
      ["double bass", "strings.contrabass", "F", 4, -1, "E", 1],
      ["xylophone", "pitched-percussion.xylophone", "G", 2, 1, "C", 5],
      ["glockenspiel", "pitched-percussion.glockenspiel", "G", 2, 2, "G", 6],
    ])("writes a %s with its plain clef and written pitches", (_name, sound, sign, line, octave, step, pitchOctave) => {
      const xml = concertScore(sound, [
        attributes(clef(sign, line, octave) + partTranspose(0, 0, octave)) + wholeNote(step, pitchOctave),
      ]);
      const result = convertMusicXmlToMnx(xml);
      expect(result.parts[0]!.measures[0]!.clefs![0]!.clef).toEqual({ sign, staffPosition: (line - 3) * 2 });
      expect(result.parts[0]!.transposition).toEqual({
        interval: { halfSteps: -12 * octave, staffDistance: -7 * octave },
        prefersWrittenPitches: true,
      });
      expect(result.parts[0]!.measures[0]!.sequences![0]!.content[0]).toMatchObject({
        notes: [{ pitch: { step, octave: pitchOctave } }],
      });
    });

    it("writes both of a celesta's staves with plain clefs", () => {
      const xml = concertScore("keyboard.celesta", [
        attributes(`<staves>2</staves>${clef("G", 2, 1, 1)}${clef("F", 4, 1, 2)}${partTranspose(0, 0, 1)}`) +
          wholeNote("C", 5, 1) +
          `<backup><duration>4</duration></backup>` +
          wholeNote("C", 4, 2),
      ]);
      expect(clefs(xml)[0]!.map(({ sign, octave }) => ({ sign, octave }))).toEqual([
        { sign: "G", octave: undefined },
        { sign: "F", octave: undefined },
      ]);
    });

    it("writes later octave clefs plain, and leaves other clef changes alone", () => {
      const xml = concertScore("strings.contrabass", [
        attributes(clef("F", 4, -1) + partTranspose(0, 0, -1)) + wholeNote("E", 1),
        `<attributes>${clef("C", 4)}</attributes>${wholeNote("C", 3)}`,
        `<attributes>${clef("F", 4, -1)}</attributes>${wholeNote("E", 1)}`,
      ]);
      expect(clefs(xml).map((measure) => measure?.map(({ sign, octave }) => ({ sign, octave })))).toEqual([
        [{ sign: "F", octave: undefined }],
        [{ sign: "C", octave: undefined }],
        [{ sign: "F", octave: undefined }],
      ]);
    });

    it("keeps a tenor voice's octave clef, which has no transposition", () => {
      const xml = concertScore("voice.tenor", [attributes(clef("G", 2, -1)) + wholeNote("C", 3)]);
      const result = convertMusicXmlToMnx(xml);
      expect(result.parts[0]!.measures[0]!.clefs![0]!.clef.octave).toBe(-1);
      expect(result.parts[0]!.transposition).toBeUndefined();
    });

    it("keeps the octave clef of a tenor saxophone, whose transposition isn't an octave", () => {
      const xml = concertScore("wind.reed.saxophone.tenor", [
        attributes(clef("G", 2, -1) + partTranspose(-1, -2, -1)) + wholeNote("C", 3),
      ]);
      const result = convertMusicXmlToMnx(xml);
      expect(result.parts[0]!.measures[0]!.clefs![0]!.clef.octave).toBe(-1);
      expect(result.parts[0]!.transposition).toEqual({ interval: { halfSteps: 14, staffDistance: 8 } });
    });

    it("keeps the octave clef in a concert score from other software", () => {
      const xml = concertScore(
        "strings.contrabass",
        [attributes(clef("F", 4, -1) + partTranspose(0, 0, -1)) + wholeNote("E", 1)],
        "<identification><encoding><software>Finale</software></encoding></identification>",
      );
      const result = convertMusicXmlToMnx(xml);
      expect(result.parts[0]!.measures[0]!.clefs![0]!.clef.octave).toBe(-1);
      expect(result.parts[0]!.transposition).toEqual({
        interval: { halfSteps: 12, staffDistance: 7 },
        prefersWrittenPitches: true,
      });
    });
  });

  it("converts Bb clarinet: flips interval sign and stores sounding pitch", () => {
    // Bb clarinet: MusicXML transpose chromatic=-2, diatonic=-1 means
    // (written → sounding) is down a major 2nd. Written D4 sounds as C4.
    // MNX must store the sounding pitch and an inverted interval (+2 / +1).
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Clarinet in Bb</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
        <transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>
      </attributes>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
    const result = convertMusicXmlToMnx(xml);
    expect(result.parts[0]!.transposition).toEqual({
      interval: { halfSteps: 2, staffDistance: 1 },
    });
    const event = result.parts[0]!.measures[0]!.sequences![0]!.content[0]! as {
      notes: { pitch: { step: string; octave: number; alter?: number } }[];
    };
    expect(event.notes![0]!.pitch).toEqual({ step: "C", octave: 4 });
  });

  it("Bb clarinet written C4 sounds as Bb3", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Clarinet in Bb</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
        <transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>
      </attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
    const result = convertMusicXmlToMnx(xml);
    const event = result.parts[0]!.measures[0]!.sequences![0]!.content[0]! as {
      notes: { pitch: { step: string; octave: number; alter?: number } }[];
    };
    expect(event.notes![0]!.pitch).toEqual({ step: "B", octave: 3, alter: -1 });
  });

  it("Horn in F: written G4 sounds as C4, interval halfSteps=+7 staffDistance=+4", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Horn in F</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
        <transpose><diatonic>-4</diatonic><chromatic>-7</chromatic></transpose>
      </attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
    const result = convertMusicXmlToMnx(xml);
    expect(result.parts[0]!.transposition).toEqual({
      interval: { halfSteps: 7, staffDistance: 4 },
    });
    const event = result.parts[0]!.measures[0]!.sequences![0]!.content[0]! as {
      notes: { pitch: { step: string; octave: number; alter?: number } }[];
    };
    expect(event.notes![0]!.pitch).toEqual({ step: "C", octave: 4 });
  });

  it("respects octave-change: bass clarinet written C4 sounds as Bb2", () => {
    // Bass clarinet in Bb: chromatic=-2, diatonic=-1, octave-change=-1.
    // Written C4 → sounding Bb2.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Bass Clarinet</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
        <transpose><diatonic>-1</diatonic><chromatic>-2</chromatic><octave-change>-1</octave-change></transpose>
      </attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
    const result = convertMusicXmlToMnx(xml);
    expect(result.parts[0]!.transposition).toEqual({
      interval: { halfSteps: 14, staffDistance: 8 },
    });
    const event = result.parts[0]!.measures[0]!.sequences![0]!.content[0]! as {
      notes: { pitch: { step: string; octave: number; alter?: number } }[];
    };
    expect(event.notes![0]!.pitch).toEqual({ step: "B", octave: 2, alter: -1 });
  });

  it("piccolo (octave up) sets prefersWrittenPitches", () => {
    // Piccolo: chromatic=0, diatonic=0, octave-change=1 — a pure-octave
    // transposer that should stay at written pitch even in a concert score.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piccolo</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
        <transpose><diatonic>0</diatonic><chromatic>0</chromatic><octave-change>1</octave-change></transpose>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
    const result = convertMusicXmlToMnx(xml);
    expect(result.parts[0]!.transposition).toEqual({
      interval: { halfSteps: -12, staffDistance: -7 },
      prefersWrittenPitches: true,
    });
  });

  it("double bass (octave down) sets prefersWrittenPitches", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Double Bass</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef>
        <transpose><diatonic>0</diatonic><chromatic>0</chromatic><octave-change>-1</octave-change></transpose>
      </attributes>
      <note><pitch><step>E</step><octave>2</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
    const result = convertMusicXmlToMnx(xml);
    expect(result.parts[0]!.transposition).toEqual({
      interval: { halfSteps: 12, staffDistance: 7 },
      prefersWrittenPitches: true,
    });
  });
});

describe("convertMusicXmlToMnx — beams", () => {
  it("creates beam groups", () => {
    const xml = wrapScore(
      `
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><beam number="1">begin</beam></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><beam number="1">continue</beam></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><beam number="1">end</beam></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
    `,
      { divisions: 2 },
    );
    const measure = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!;
    expect(measure.beams).toBeDefined();
    expect(measure.beams![0]!.events).toHaveLength(3);
  });

  it("preserves numbered inner beams and directed hooks recursively", () => {
    const xml = wrapScore(
      `
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>32nd</type><beam number="1">begin</beam><beam number="2">begin</beam><beam number="3">begin</beam></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>32nd</type><beam number="1">continue</beam><beam number="2">end</beam><beam number="3">end</beam></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>32nd</type><beam number="1">continue</beam><beam number="2">forward hook</beam></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><type>32nd</type><beam number="1">end</beam><beam number="2">backward hook</beam></note>
    `,
      { divisions: 4 },
    );
    const measure = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!;
    const ids = measure.sequences![0]!.content.map((item) => ("id" in item ? item.id : undefined));

    expect(measure.beams).toEqual([
      {
        events: ids,
        beams: [
          { events: ids.slice(0, 2), beams: [{ events: ids.slice(0, 2) }] },
          { events: [ids[2]], direction: "right" },
          { events: [ids[3]], direction: "left" },
        ],
      },
    ]);
  });

  it("nests deeper hooks beneath a hook on the same note", () => {
    const xml = wrapScore(
      `
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>32nd</type><beam number="1">begin</beam><beam number="2">forward hook</beam><beam number="3">forward hook</beam></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>32nd</type><beam number="1">end</beam></note>
    `,
      { divisions: 4 },
    );
    const measure = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!;
    const firstId = measure.sequences![0]!.content[0]!;
    const secondId = measure.sequences![0]!.content[1]!;

    expect(measure.beams).toEqual([
      {
        events: ["id" in firstId ? firstId.id : undefined, "id" in secondId ? secondId.id : undefined],
        beams: [
          {
            events: ["id" in firstId ? firstId.id : undefined],
            direction: "right",
            beams: [{ events: ["id" in firstId ? firstId.id : undefined], direction: "right" }],
          },
        ],
      },
    ]);
  });

  it("preserves cross-staff beams while isolating independent voices", () => {
    const xml = wrapScore(
      `
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><voice>1</voice><staff>1</staff><beam number="1">begin</beam></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><voice>2</voice><staff>1</staff><beam number="1">begin</beam></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><voice>1</voice><staff>2</staff><beam number="1">continue</beam></note>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><voice>1</voice><staff>1</staff><beam number="1">end</beam></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><voice>2</voice><staff>1</staff><beam number="1">end</beam></note>
    `,
      { divisions: 1 },
    );
    const measure = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!;
    const eventIds = (sequenceIndex: number): string[] =>
      measure
        .sequences![sequenceIndex]!.content.map((item) => ("id" in item ? item.id : undefined))
        .filter((id): id is string => id !== undefined);
    const voice1Ids = eventIds(0);
    const voice2Ids = eventIds(1);

    expect(measure.beams).toEqual([{ events: voice1Ids }, { events: voice2Ids }]);
  });

  it("does not duplicate event IDs when chord notes repeat beam marks", () => {
    const xml = wrapScore(
      `
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><beam number="1">begin</beam></note>
      <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><beam number="1">begin</beam></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><beam number="1">end</beam></note>
      <note><chord/><pitch><step>F</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><beam number="1">end</beam></note>
    `,
      { divisions: 1 },
    );
    const measure = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!;
    const events = measure.sequences![0]!.content;

    expect(events).toHaveLength(2);
    expect(measure.beams?.[0]?.events).toEqual(events.map((item) => ("id" in item ? item.id : undefined)));
    expect(new Set(measure.beams?.[0]?.events).size).toBe(2);
  });

  it("stores a cross-measure beam on the measure where it begins", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Test</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>1</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><beam number="1">begin</beam></note>
    </measure>
    <measure number="2">
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><beam number="1">end</beam></note>
    </measure>
  </part>
</score-partwise>`;
    const result = convertMusicXmlToMnx(xml);
    const first = result.parts[0]!.measures[0]!;
    const second = result.parts[0]!.measures[1]!;
    const firstId = first.sequences![0]!.content[0]!;
    const secondId = second.sequences![0]!.content[0]!;

    expect(first.beams).toEqual([
      { events: ["id" in firstId ? firstId.id : undefined, "id" in secondId ? secondId.id : undefined] },
    ]);
    expect(second.beams).toBeUndefined();
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Wedges (standard gradual dynamic groups), slurs, metadata, time display
// ═══════════════════════════════════════════════════════════════════════

describe("convertMusicXmlToMnx — wedges", () => {
  it("preserves wedges when vendor extensions are disabled", () => {
    const xml = wrapScore(`
      <direction><direction-type><wedge type="crescendo"/></direction-type></direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
      <direction><direction-type><wedge type="stop"/></direction-type></direction>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
    `);
    const measure = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!;
    expect(measure.dynamics).toHaveLength(1);
    expect(measure.dynamics![0]).toMatchObject({ type: "gradual", wedgeType: "increasing" });
  });

  it("pairs crescendo + stop into a single hairpin span with an end position", () => {
    const xml = wrapScore(`
      <direction><direction-type><wedge type="crescendo"/></direction-type></direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
      <direction><direction-type><wedge type="stop"/></direction-type></direction>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
    `);
    const score = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });
    const measure = score.parts[0]!.measures[0]!;
    const measureId = score.global.measures[0]!.id;
    const hairpins = measure.dynamics!.filter((group) => group.type === "gradual");
    expect(hairpins).toHaveLength(1);
    expect(hairpins[0]!.wedgeType).toBe("increasing");
    expect(hairpins[0]!.end!.measure).toBe(measureId);
  });

  it("maps diminuendo wedges to decrescendo hairpins", () => {
    const xml = wrapScore(`
      <direction><direction-type><wedge type="diminuendo"/></direction-type></direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
      <direction><direction-type><wedge type="stop"/></direction-type></direction>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
    `);
    const measure = convertMusicXmlToMnx(xml, { includeVendorExtensions: true }).parts[0]!.measures[0]!;
    const hairpins = measure.dynamics!.filter((group) => group.type === "gradual");
    expect(hairpins[0]!.wedgeType).toBe("decreasing");
  });

  it("pairs pedal start + stop into a single sustain pedal span", () => {
    const xml = wrapScore(`
      <direction><direction-type><pedal type="start"/></direction-type></direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
      <direction><direction-type><pedal type="stop"/></direction-type></direction>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
    `);
    const measure = convertMusicXmlToMnx(xml, { includeVendorExtensions: true }).parts[0]!.measures[0]!;
    const ext = (measure as unknown as Record<string, unknown>)._x as { viritura: Record<string, unknown> };
    const pedals = ext.viritura["pedals"] as { type: string; end: { measure: string } }[];
    expect(pedals).toHaveLength(1);
    expect(pedals[0]!.type).toBe("sustain");
    expect(pedals[0]!.end).toBeDefined();
  });

  it("emits standalone words as text expressions with placement", () => {
    const xml = wrapScore(`
      <direction placement="above"><direction-type><words>dolce</words></direction-type></direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    `);
    const measure = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!;
    const expressions = measure.text!;
    expect(expressions).toHaveLength(1);
    expect(expressions[0]!.text).toEqual([{ text: "dolce" }]);
    expect(expressions[0]!.placement).toBe("above");
  });

  it("maps above MusicXML system='only-top' words to global system text", () => {
    const xml = wrapScore(`
      <direction placement="above" system="only-top">
        <direction-type><words>Con brio</words></direction-type>
      </direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    `);
    const score = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });
    const global = score.global.measures[0]! as {
      _x?: { viritura: { systemText?: { id: string; text: { text: string }[]; placement: string }[] } };
    };
    const partMeasure = score.parts[0]!.measures[0]!;

    expect(global._x?.viritura.systemText).toHaveLength(1);
    expect(global._x?.viritura.systemText?.[0]).toMatchObject({
      id: expect.any(String),
      text: [{ text: "Con brio" }],
      placement: "above",
    });
    expect(partMeasure.text).toBeUndefined();
  });

  it.each([
    ["also-top", "above"],
    ["only-top", "below"],
  ])("diagnoses unsupported system='%s' with %s placement and keeps the staff text", (relation, placement) => {
    const xml = wrapScore(`
      <direction placement="${placement}" system="${relation}">
        <direction-type><words>Espressivo</words></direction-type>
      </direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    `);
    const diagnostics = new DiagnosticCollector();
    const score = convertMusicXmlToMnx(xml, { includeVendorExtensions: true, diagnostics });
    const partMeasure = score.parts[0]!.measures[0]!;

    expect(partMeasure.text).toHaveLength(1);
    expect(partMeasure.text?.[0]).toMatchObject({
      type: "expression",
      text: [{ text: "Espressivo" }],
      placement,
    });
    expect(diagnostics.all()).toContainEqual(
      expect.objectContaining({ code: "musicxml-system-relation", severity: "warning" }),
    );
    expect(score.global.measures[0]!._x?.viritura?.systemText).toBeUndefined();
  });

  it("dedupes identical words repeated across direction-types in one direction", () => {
    // Some exporters emit a single <direction> with two <direction-type>
    // children carrying the identical <words> (e.g. "pizz."). Only one staff
    // text expression should result, not a duplicate.
    const xml = wrapScore(`
      <direction placement="above">
        <direction-type><words>pizz.</words></direction-type>
        <direction-type><words>pizz.</words></direction-type>
      </direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    `);
    const measure = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!;
    const expressions = measure.text!;
    expect(expressions).toHaveLength(1);
    expect(expressions[0]!.text).toEqual([{ text: "pizz." }]);
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Octave shifts (8va / 8vb) — first-class MNX `ottavas`, paired across
// measures at the part level (regression: stops in a later measure were
// dropped, leaving the span pointing back at its own start position).
// ═══════════════════════════════════════════════════════════════════════

type OttavaSpan = {
  value: number;
  position: { fraction: [number, number] };
  end: { measure: string; position: { fraction: [number, number] } };
  staff?: number;
};

describe("convertMusicXmlToMnx — octave shifts", () => {
  it.each([
    ["down", 8, 1, 5],
    ["up", 8, -1, 3],
    ["down", 15, 2, 7],
    ["up", 15, -2, 2],
  ] as const)("preserves encoded pitch for %s size %i", (type, size, value, octave) => {
    const xml = wrapScore(`
      <direction><direction-type><octave-shift type="${type}" size="${size}"/></direction-type></direction>
      <note><pitch><step>G</step><octave>${octave}</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><chord/><pitch><step>E</step><alter>-1</alter><octave>${octave}</octave></pitch><duration>1</duration><type>quarter</type></note>
      <direction><direction-type><octave-shift type="stop" size="${size}"/></direction-type></direction>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>3</duration><type>half</type><dot/></note>
    `);
    const measure = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!;
    expect(measure.sequences![0]!.content[0]).toMatchObject({
      notes: [{ pitch: { step: "G", octave } }, { pitch: { step: "E", alter: -1, octave } }],
    });
    expect(measure.ottavas![0]).toMatchObject({ value, end: { position: { fraction: [0, 1] } } });
  });

  it("reports unpaired octave-shift boundaries instead of failing the import", () => {
    const note = (octave: number) =>
      `<note><pitch><step>C</step><octave>${octave}</octave></pitch><duration>1</duration><type>quarter</type></note>`;
    const stray = wrapScore(
      `${note(5)}<direction><direction-type><octave-shift type="stop" size="8"/></direction-type></direction>${note(5)}${note(5)}${note(5)}`,
    );
    const strayDiagnostics = new DiagnosticCollector();
    const strayScore = convertMusicXmlToMnx(stray, { diagnostics: strayDiagnostics });
    expect(strayScore.parts[0]!.measures[0]!.ottavas).toBeUndefined();
    expect(strayDiagnostics.all()).toContainEqual(expect.objectContaining({ code: "musicxml-ottava" }));

    const unclosed = wrapScore(
      `${note(5)}<direction><direction-type><octave-shift type="down" size="8"/></direction-type></direction>${note(6)}${note(6)}${note(6)}`,
    );
    const unclosedDiagnostics = new DiagnosticCollector();
    const unclosedScore = convertMusicXmlToMnx(unclosed, { diagnostics: unclosedDiagnostics });
    expect(unclosedScore.parts[0]!.measures[0]!.ottavas).toEqual([
      expect.objectContaining({
        value: 1,
        position: { fraction: [1, 4] },
        end: expect.objectContaining({ position: { fraction: [3, 4] } }),
      }),
    ]);
    expect(unclosedScore.parts[0]!.measures[0]!.sequences![0]!.content[1]).toMatchObject({
      notes: [{ pitch: { octave: 6 } }],
    });
    expect(unclosedDiagnostics.all()).toContainEqual(expect.objectContaining({ code: "musicxml-ottava" }));
  });

  it("pairs an octave-shift start + stop within a single measure", () => {
    // "down" octave-shift sounds an octave higher → 8va (value 1).
    const xml = wrapScore(`
      <direction><direction-type><octave-shift type="down" size="8"/></direction-type></direction>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
      <direction><direction-type><octave-shift type="stop" size="8"/></direction-type></direction>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
    `);
    const score = convertMusicXmlToMnx(xml);
    const measure = score.parts[0]!.measures[0]!;
    const measureId = score.global.measures[0]!.id;
    const ottavas = measure.ottavas as OttavaSpan[] | undefined;
    expect(ottavas).toHaveLength(1);
    expect(ottavas![0]!.value).toBe(1);
    expect(ottavas![0]!.position.fraction).toEqual([0, 1]);
    // MNX ends at the onset of the last affected event, not the stop boundary.
    expect(ottavas![0]!.end.measure).toBe(measureId);
    expect(ottavas![0]!.end.position.fraction).toEqual([0, 1]);
  });

  it("pairs an octave-shift whose stop is in a later measure", () => {
    // The shift opens in measure 1 and closes in measure 2. Before the fix the
    // stop (in a fresh measure) was dropped and the start kept a bogus end at
    // measure 1, position 0 — making the span collapse to nothing.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Test</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef></attributes>
      <direction><direction-type><octave-shift type="down" size="8"/></direction-type></direction>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
      <direction><direction-type><octave-shift type="stop" size="8"/></direction-type></direction>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`;
    const score = convertMusicXmlToMnx(xml);
    const startMeasure = score.parts[0]!.measures[0]!;
    const m2Id = score.global.measures[1]!.id;
    const ottavas = startMeasure.ottavas as OttavaSpan[] | undefined;
    // The completed span is attached to its START measure (measure 1).
    expect(ottavas).toHaveLength(1);
    expect(ottavas![0]!.value).toBe(1);
    expect(ottavas![0]!.position.fraction).toEqual([0, 1]);
    // Its final affected note starts at the beginning of measure 2.
    expect(ottavas![0]!.end.measure).toBe(m2Id);
    expect(ottavas![0]!.end.position.fraction).toEqual([0, 1]);
    expect(score.parts[0]!.measures[1]!.sequences![0]!.content).toMatchObject([
      { notes: [{ pitch: { step: "D", octave: 5 } }] },
      { notes: [{ pitch: { step: "E", octave: 5 } }] },
    ]);
    // The stop measure itself carries no ottava span.
    expect(score.parts[0]!.measures[1]!.ottavas).toBeUndefined();
  });

  it("maps size 15 to a two-octave shift and `up` to a negative value", () => {
    const xml = wrapScore(`
      <direction><direction-type><octave-shift type="up" size="15"/></direction-type></direction>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration><type>half</type></note>
      <direction><direction-type><octave-shift type="stop" size="15"/></direction-type></direction>
      <note><pitch><step>D</step><octave>3</octave></pitch><duration>2</duration><type>half</type></note>
    `);
    const measure = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!;
    const ottavas = measure.ottavas as OttavaSpan[] | undefined;
    expect(ottavas).toHaveLength(1);
    expect(ottavas![0]!.value).toBe(-2);
  });

  it.each([
    ["down", 3],
    ["up", -3],
  ] as const)("maps size 22 with `%s` direction to a three-octave shift", (type, expected) => {
    const xml = wrapScore(`
      <direction><direction-type><octave-shift type="${type}" size="22"/></direction-type></direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
      <direction><direction-type><octave-shift type="stop" size="22"/></direction-type></direction>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
    `);
    const ottavas = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.ottavas as OttavaSpan[] | undefined;
    expect(ottavas).toHaveLength(1);
    expect(ottavas![0]!.value).toBe(expected);
  });
});

describe("convertMusicXmlToMnx — slurs", () => {
  it("converts slur start with target and side", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type>
        <notations><slur type="start" number="1" placement="above"/></notations>
      </note>
      <note>
        <pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>half</type>
        <notations><slur type="stop" number="1"/></notations>
      </note>
    `);
    const content = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.sequences![0]!.content;
    const ev0 = content[0]! as { slurs: { target: string; side: string }[] };
    expect(ev0.slurs[0]!.target).toBeDefined();
    expect(ev0.slurs[0]!.side).toBe("up");
  });

  it("slur target matches stop event ID", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type>
        <notations><slur type="start" number="1"/></notations>
      </note>
      <note>
        <pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>half</type>
        <notations><slur type="stop" number="1"/></notations>
      </note>
    `);
    const content = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.sequences![0]!.content;
    const ev0 = content[0]! as { slurs: { target: string }[]; id?: string };
    const ev1 = content[1]! as { id?: string };
    expect(ev0.slurs[0]!.target).toBe(ev1.id);
  });

  it("cross-measure slur pairs correctly", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>T</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type>
        <notations><slur type="start" number="1"/></notations>
      </note>
    </measure>
    <measure number="2">
      <note>
        <pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>whole</type>
        <notations><slur type="stop" number="1"/></notations>
      </note>
    </measure>
  </part>
</score-partwise>`;
    const mnx = convertMusicXmlToMnx(xml);
    const m0content = mnx.parts[0]!.measures[0]!.sequences![0]!.content;
    const m1content = mnx.parts[0]!.measures[1]!.sequences![0]!.content;
    const startEv = m0content[0]! as { slurs: { target: string }[] };
    const stopEv = m1content[0]! as { id?: string };
    expect(startEv.slurs[0]!.target).toBe(stopEv.id);
  });

  it("slur starting on a grace note targets the following principal note", () => {
    const xml = wrapScore(`
      <note>
        <grace slash="yes"/>
        <pitch><step>B</step><octave>4</octave></pitch><type>eighth</type>
        <notations><slur type="start" number="1"/></notations>
      </note>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type>
        <notations><slur type="stop" number="1"/></notations>
      </note>
    `);
    const content = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.sequences![0]!.content;
    const grace = content[0]! as { type: string; content: { slurs?: { target: string }[] }[] };
    const principal = content[1]! as { id?: string };
    expect(grace.type).toBe("grace");
    expect(grace.content[0]!.slurs?.[0]!.target).toBe(principal.id);
  });

  it("slur stopping on a grace note resolves to the grace event ID", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type>
        <notations><slur type="start" number="1"/></notations>
      </note>
      <note>
        <grace slash="yes"/>
        <pitch><step>B</step><octave>4</octave></pitch><type>eighth</type>
        <notations><slur type="stop" number="1"/></notations>
      </note>
    `);
    const content = convertMusicXmlToMnx(xml).parts[0]!.measures[0]!.sequences![0]!.content;
    const principal = content[0]! as { slurs: { target: string }[] };
    const grace = content[1]! as { type: string; content: { id?: string }[] };
    expect(grace.type).toBe("grace");
    expect(principal.slurs[0]!.target).toBe(grace.content[0]!.id);
  });
});

describe("convertMusicXmlToMnx — metadata", () => {
  it("extracts composer and title", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <identification><creator type="composer">J.S. Bach</creator></identification>
  <part-list><score-part id="P1"><part-name>T</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
    const ext = (
      convertMusicXmlToMnx(xml, { includeVendorExtensions: true }) as unknown as {
        _x: { viritura: { metadata: Record<string, string> } };
      }
    )._x;
    expect(ext.viritura.metadata.composer).toBe("J.S. Bach");
  });
});

describe("convertMusicXmlToMnx — chord symbols", () => {
  it("converts a positioned major-seventh slash chord", () => {
    const xml = wrapScore(
      `
      <harmony>
        <root><root-step>F</root-step><root-alter>1</root-alter></root>
        <kind text="M7">major-seventh</kind>
        <bass><bass-step>A</bass-step><bass-alter>1</bass-alter></bass>
        <offset>2</offset>
        <staff>2</staff>
      </harmony>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><type>whole</type></note>
    `,
      { divisions: 2 },
    );

    const converted = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });

    expect(converted.global.measures[0]!._x?.viritura.chordSymbols).toEqual([
      {
        position: { fraction: [1, 4] },
        root: { step: "F", alter: 1 },
        quality: "major",
        kindText: "M7",
        extension: 7,
        bass: { step: "A", alter: 1 },
      },
    ]);
    expect(converted.parts[0]!.measures[0]!._x?.viritura.chordSymbols).toBeUndefined();
  });

  it("preserves MusicXML chord kinds outside the Viritura quality model", () => {
    const xml = wrapScore(`
      <harmony><root><root-step>C</root-step></root><kind>Neapolitan</kind></harmony>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    `);
    const diagnostics = new DiagnosticCollector();

    const converted = convertMusicXmlToMnx(xml, { includeVendorExtensions: true, diagnostics });

    expect(diagnostics.all().map((diagnostic) => diagnostic.code)).toContain("musicxml-harmony-kind");
    expect(converted.global.measures[0]!._x?.viritura.chordSymbols).toEqual([
      expect.objectContaining({
        position: { fraction: [0, 1] },
        root: { step: "C" },
        quality: "other",
        kindText: "Neapolitan",
        rawText: expect.any(String),
      }),
    ]);
  });

  it("preserves chord kinds that name inherited object properties", () => {
    const xml = wrapScore(`
      <harmony><root><root-step>C</root-step></root><kind>constructor</kind></harmony>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    `);

    const converted = convertMusicXmlToMnx(xml, { includeVendorExtensions: true });

    expect(converted.global.measures[0]!._x?.viritura.chordSymbols).toEqual([
      expect.objectContaining({ quality: "other", kindText: "constructor" }),
    ]);
  });

  it("merges matching staff harmonies globally and warns when a lower staff conflicts", () => {
    const xml = wrapScore(
      `
      <harmony>
        <root><root-step>C</root-step></root><kind>major</kind><staff>1</staff>
      </harmony>
      <harmony>
        <root><root-step>C</root-step></root><kind>major</kind><staff>2</staff>
      </harmony>
      <forward><duration>1</duration></forward>
      <harmony>
        <root><root-step>D</root-step></root><kind>minor</kind><staff>1</staff>
      </harmony>
      <harmony>
        <root><root-step>E</root-step></root><kind>minor</kind><staff>2</staff>
      </harmony>
      <backup><duration>1</duration></backup>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><staff>1</staff>
      </note>
      <backup><duration>4</duration></backup>
      <note>
        <pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><type>whole</type><staff>2</staff>
      </note>
    `,
      { divisions: 1, staves: 2 },
    );

    const diagnostics = new DiagnosticCollector();
    const converted = convertMusicXmlToMnx(xml, { includeVendorExtensions: true, diagnostics });

    expect(converted.global.measures[0]!._x?.viritura.chordSymbols).toEqual([
      {
        position: { fraction: [0, 1] },
        root: { step: "C" },
        quality: "major",
      },
      {
        position: { fraction: [1, 4] },
        root: { step: "D" },
        quality: "minor",
      },
    ]);
    expect(converted.parts[0]!.measures[0]!._x?.viritura.chordSymbols).toBeUndefined();
    expect(converted.parts[0]!._x?.viritura.chordSymbolVisibility).toBe("show");
    expect(diagnostics.all()).toEqual([
      expect.objectContaining({ severity: "warning", code: "musicxml-harmony-conflict" }),
    ]);

    const staffs = converted.layouts![0]!.content[0]!;
    expect(staffs.type).toBe("group");
    if (staffs.type !== "group") return;
    expect(staffs.content.every((item) => item.type === "staff" && !("_x" in item))).toBe(true);
  });

  it("keeps only the top staff harmony globally when MusicXML staff harmonies conflict", () => {
    const xml = wrapScore(
      `
      <harmony>
        <root><root-step>C</root-step></root><kind>major</kind><staff>1</staff>
      </harmony>
      <harmony>
        <root><root-step>D</root-step></root><kind>minor</kind><staff>2</staff>
      </harmony>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><staff>1</staff>
      </note>
      <backup><duration>4</duration></backup>
      <note>
        <pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><type>whole</type><staff>2</staff>
      </note>
    `,
      { staves: 2 },
    );

    const diagnostics = new DiagnosticCollector();
    const converted = convertMusicXmlToMnx(xml, { includeVendorExtensions: true, diagnostics });

    expect(converted.global.measures[0]!._x?.viritura.chordSymbols).toEqual([
      {
        position: { fraction: [0, 1] },
        root: { step: "C" },
        quality: "major",
      },
    ]);
    expect(converted.parts[0]!.measures[0]!._x?.viritura.chordSymbols).toBeUndefined();
    expect(converted.parts[0]!._x?.viritura.chordSymbolVisibility).toBe("show");
    expect(diagnostics.all()).toEqual([
      expect.objectContaining({ severity: "warning", code: "musicxml-harmony-conflict" }),
    ]);

    const group = converted.layouts![0]!.content[0]!;
    expect(group.type).toBe("group");
    if (group.type !== "group") return;
    expect(group.content.every((item) => item.type === "staff" && !("_x" in item))).toBe(true);
  });

  it("collapses equivalent MusicXML staff harmony lanes into one global track", () => {
    const xml = wrapScore(
      `
      <harmony>
        <root><root-step>C</root-step></root><kind>major</kind><staff>1</staff>
      </harmony>
      <harmony>
        <root><root-step>C</root-step></root><kind>major</kind><staff>2</staff>
      </harmony>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><staff>1</staff>
      </note>
      <backup><duration>4</duration></backup>
      <note>
        <pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><type>whole</type><staff>2</staff>
      </note>
    `,
      { staves: 2 },
    );

    const diagnostics = new DiagnosticCollector();
    const converted = convertMusicXmlToMnx(xml, { includeVendorExtensions: true, diagnostics });

    expect(converted.global.measures[0]!._x?.viritura.chordSymbols).toHaveLength(1);
    expect(converted.parts[0]!.measures[0]!._x?.viritura.chordSymbols).toBeUndefined();
    expect(converted.parts[0]!._x?.viritura.chordSymbolVisibility).toBe("show");
    expect(diagnostics.all()).toEqual([]);
    const group = converted.layouts![0]!.content[0]!;
    expect(group.type).toBe("group");
    if (group.type !== "group") return;
    expect(group.content.every((item) => item.type === "staff" && !("_x" in item))).toBe(true);
  });

  it("preserves unsupported numeral harmony as global raw text with a warning", () => {
    const xml = wrapScore(`
      <harmony><numeral><numeral-root>5</numeral-root></numeral><kind>dominant</kind></harmony>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    `);
    const diagnostics = new DiagnosticCollector();

    const converted = convertMusicXmlToMnx(xml, { includeVendorExtensions: true, diagnostics });

    expect(converted.parts[0]!.measures[0]!._x?.viritura.chordSymbols).toBeUndefined();
    expect(converted.global.measures[0]!._x?.viritura.chordSymbols).toEqual([
      expect.objectContaining({ position: { fraction: [0, 1] }, rawText: expect.stringMatching(/\S/) }),
    ]);
    expect(diagnostics.all()).toEqual([expect.objectContaining({ severity: "warning" })]);
    expect(diagnostics.all().map((diagnostic) => diagnostic.code)).not.toContain("musicxml-harmony-dropped");
  });
});

describe("convertMusicXmlToMnx — color", () => {
  it("preserves color on keys, clefs, segnos, and grace groups", () => {
    const xml = wrapScore(`
      <direction><direction-type><segno color="#3333AA"/></direction-type></direction>
      <note color="#AA6600">
        <grace slash="yes"/>
        <pitch><step>D</step><octave>5</octave></pitch><type>eighth</type>
      </note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>
    `)
      .replace("<key>", '<key color="#228844">')
      .replace("<clef>", '<clef color="#AA2222">');

    const result = convertMusicXmlToMnx(xml);
    const grace = result.parts[0]!.measures[0]!.sequences![0]!.content[0] as { color?: string };

    expect(result.global.measures[0]!.key?.color).toBe("#228844");
    expect(result.global.measures[0]!.segno?.color).toBe("#3333aa");
    expect(result.parts[0]!.measures[0]!.clefs?.[0]?.clef.color).toBe("#aa2222");
    expect(grace.color).toBe("#aa6600");
  });

  it("preserves color on volta endings", () => {
    const xml = wrapScore(`
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
      <barline location="right"><ending number="1" type="start" color="#2244AA"/></barline>
    `);

    expect(convertMusicXmlToMnx(xml).global.measures[0]!.ending?.color).toBe("#2244aa");
  });
});

describe("convertMusicXmlToMnx — clef.hide", () => {
  it('maps <clef print-object="no"> to native clef.hide', () => {
    const xml = wrapScore(
      `<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>`,
    ).replace("<clef>", '<clef print-object="no">');

    const result = convertMusicXmlToMnx(xml);
    expect(result.parts[0]!.measures[0]!.clefs?.[0]?.clef.hide).toBe(true);
  });

  it('omits clef.hide when print-object is not "no"', () => {
    const xml = wrapScore(
      `<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>whole</type></note>`,
    );

    const result = convertMusicXmlToMnx(xml);
    expect(result.parts[0]!.measures[0]!.clefs?.[0]?.clef.hide).toBeUndefined();
  });
});

describe("convertMusicXmlToMnx — lossy diagnostics", () => {
  it("reports features with no implemented conversion target", () => {
    const xml = wrapScore(`
      <harmony><root><root-step>C</root-step></root><kind>major</kind></harmony>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations>
          <ornaments><shake/></ornaments>
          <glissando type="start" number="1"/>
          <slide type="start" number="1"/>
          <non-arpeggiate type="top"/>
        </notations>
      </note>
    `);
    const diagnostics = new DiagnosticCollector();

    convertMusicXmlToMnx(xml, { includeVendorExtensions: true, diagnostics });

    expect(diagnostics.all().map((diagnostic) => diagnostic.code)).toEqual(["musicxml-shake"]);
  });

  it("only recommends extensions for details they actually preserve", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <type>whole</type>
        <notations>
          <ornaments><trill-mark/><shake/></ornaments>
        </notations>
      </note>
    `);
    const diagnostics = new DiagnosticCollector();

    convertMusicXmlToMnx(xml, { diagnostics });

    expect(diagnostics.all().map((diagnostic) => diagnostic.code)).toEqual(["musicxml-shake", "musicxml-trill"]);
  });
});

describe("convertMusicXmlToMnx — time display", () => {
  it("handles common time symbol", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>T</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions><key><fifths>0</fifths></key>
        <time symbol="common"><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
    expect(convertMusicXmlToMnx(xml).global.measures[0]!.time).toEqual({ count: 4, unit: 4, display: "common" });
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Layout grouping
// ═══════════════════════════════════════════════════════════════════════

describe("convertMusicXmlToMnx — layout", () => {
  it("builds layout with bracket groups", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <part-group type="start" number="1"><group-symbol>bracket</group-symbol></part-group>
    <score-part id="P1"><part-name>Flute</part-name></score-part>
    <score-part id="P2"><part-name>Oboe</part-name></score-part>
    <part-group type="stop" number="1"/>
    <score-part id="P3"><part-name>Violin I</part-name></score-part>
  </part-list>
  <part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><rest/><duration>4</duration><type>whole</type></note></measure></part>
  <part id="P2"><measure number="1"><attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes><note><rest/><duration>4</duration><type>whole</type></note></measure></part>
  <part id="P3"><measure number="1"><attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes><note><rest/><duration>4</duration><type>whole</type></note></measure></part>
</score-partwise>`;
    const layout = convertMusicXmlToMnx(xml).layouts![0]!;
    expect(layout.content).toHaveLength(2);
    expect(layout.content[0]!.type).toBe("group");
    expect((layout.content[0]! as { symbol: string }).symbol).toBe("bracket");
    expect(layout.content[1]!.type).toBe("staff");
  });

  it("auto-groups by instrument family", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Flute</part-name></score-part>
    <score-part id="P2"><part-name>Oboe</part-name></score-part>
    <score-part id="P3"><part-name>Violin I</part-name></score-part>
  </part-list>
  <part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><rest/><duration>4</duration><type>whole</type></note></measure></part>
  <part id="P2"><measure number="1"><attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes><note><rest/><duration>4</duration><type>whole</type></note></measure></part>
  <part id="P3"><measure number="1"><attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef></attributes><note><rest/><duration>4</duration><type>whole</type></note></measure></part>
</score-partwise>`;
    const layout = convertMusicXmlToMnx(xml).layouts![0]!;
    expect(layout.content).toHaveLength(2);
    expect(layout.content[0]!.type).toBe("group");
    expect(layout.content[1]!.type).toBe("staff");
  });
});

// ═══════════════════════════════════════════════════════════════════════
// Unpitched percussion → drum-kit
// ═══════════════════════════════════════════════════════════════════════

describe("convertMusicXmlToMnx — percussion", () => {
  /** Build a single percussion part (percussion clef) with the given notes. */
  function percussionScore(notes: string, instrumentSound?: string, partName = "Percussion"): string {
    const soundEl = instrumentSound
      ? `<score-instrument id="i1"><instrument-name>${partName}</instrument-name><instrument-sound>${instrumentSound}</instrument-sound></score-instrument>`
      : "";
    return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>${partName}</part-name>${soundEl}</score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign></clef></attributes>
      ${notes}
    </measure>
  </part>
</score-partwise>`;
  }

  it("converts pitched notes on a percussion clef into kit notes", () => {
    const xml = percussionScore(`
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
    `);
    const result = convertMusicXmlToMnx(xml);
    const part = result.parts[0]!;
    expect(part.kit).toBeDefined();
    const content = part.measures[0]!.sequences![0]!.content;
    const ev0 = content[0]! as { notes?: unknown; kitNotes?: { kitComponent: string }[] };
    expect(ev0.notes).toBeUndefined();
    expect(ev0.kitNotes).toHaveLength(1);
    const compId = ev0.kitNotes![0]!.kitComponent;
    expect(part.kit![compId]).toBeDefined();
  });

  it("registers a global GM sound for each kit component", () => {
    const xml = percussionScore(
      `<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`,
      "wood.wood-block",
    );
    const result = convertMusicXmlToMnx(xml);
    const part = result.parts[0]!;
    const compId = Object.keys(part.kit!)[0]!;
    const soundId = part.kit![compId]!.sound!;
    expect(result.global.sounds).toBeDefined();
    // wood.wood-block → GM Hi Wood Block (76)
    expect(result.global.sounds![soundId]!.midiNumber).toBe(76);
  });

  it("requests review when percussion sounds are inferred only from staff position", () => {
    const reviews: import("../convert").PercussionImportReview[] = [];
    const xml = percussionScore(
      `<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`,
    );
    convertMusicXmlToMnx(xml, { percussionReviews: reviews });
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({ partId: "P1", partName: "Percussion", confidence: "low" });
  });

  it("does not request review for a recognized MusicXML instrument sound", () => {
    const reviews: import("../convert").PercussionImportReview[] = [];
    const xml = percussionScore(
      `<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`,
      "wood.wood-block",
    );
    convertMusicXmlToMnx(xml, { percussionReviews: reviews });
    expect(reviews).toEqual([]);
  });

  it("derives staff position to match the engine's pitch placement (G4 → 0)", () => {
    const xml = percussionScore(
      `<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`,
    );
    const result = convertMusicXmlToMnx(xml);
    const part = result.parts[0]!;
    const comp = Object.values(part.kit!)[0]!;
    expect(comp.staffPosition).toBe(0);
  });

  it("creates one kit component per distinct staff position", () => {
    const xml = percussionScore(`
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
      <note><pitch><step>F</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
    `);
    const result = convertMusicXmlToMnx(xml);
    const part = result.parts[0]!;
    expect(Object.keys(part.kit!)).toHaveLength(2);
  });

  it("does not touch pitched parts (no percussion clef)", () => {
    const xml = wrapScore(
      `<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`,
    );
    const result = convertMusicXmlToMnx(xml);
    expect(result.parts[0]!.kit).toBeUndefined();
    expect(result.global.sounds).toBeUndefined();
    const ev0 = result.parts[0]!.measures[0]!.sequences![0]!.content[0]! as { notes?: unknown[] };
    expect(ev0.notes).toHaveLength(1);
  });

  it("maps a MusicXML <notehead> onto the native kit-component field", () => {
    const xml = percussionScore(`
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><type>whole</type><notehead>x</notehead></note>
    `);
    const result = convertMusicXmlToMnx(xml);
    const comp = Object.values(result.parts[0]!.kit!)[0]!;
    expect(comp.notehead).toEqual({ shape: "x" });
  });

  it("maps a MusicXML <notehead> on a pitched note onto the native field", () => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>1</duration>
        <type>quarter</type>
        <notehead>diamond</notehead>
      </note>
    `);
    const result = convertMusicXmlToMnx(xml);
    const note = (result.parts[0]!.measures[0]!.sequences![0]!.content[0]! as { notes: { notehead?: unknown }[] })
      .notes[0]!;
    expect(note.notehead).toEqual({ shape: "diamond" });
  });

  it.each([
    ["triangle", "triangle"],
    ["inverted triangle", "triangleDown"],
    ["slash", "slash"],
    ["plus", "plus"],
    ["circle-x", "circleX"],
    ["circled", "circled"],
    ["slashed", "slashed"],
    ["back slashed", "backSlashed"],
    ["square", "square"],
  ])("maps MusicXML %s noteheads to native MNX shapes", (xmlShape, mnxShape) => {
    const xml = wrapScore(`
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration><type>whole</type>
        <notehead>${xmlShape}</notehead>
      </note>
    `);
    const score = convertMusicXmlToMnx(xml);
    const note = (
      score.parts[0]!.measures[0]!.sequences![0]!.content[0]! as {
        notes: { notehead?: unknown }[];
      }
    ).notes[0]!;

    expect(note.notehead).toEqual({ shape: mnxShape });
  });

  it("imports MuseScore's slash chords with a slash on every note", () => {
    const note = (step: string, notehead: string, chord = "") => `
      <note>${chord}
        <pitch><step>${step}</step><octave>5</octave></pitch>
        <duration>4</duration><type>whole</type>
        <notehead>${notehead}</notehead>
      </note>`;
    const score = convertMusicXmlToMnx(
      wrapScore(note("D", "slash") + note("F", "none", "<chord/>") + note("A", "none", "<chord/>")),
    );

    expect(score.parts[0]!.measures[0]!.sequences![0]!.content[0]).toMatchObject({
      notes: ["D", "F", "A"].map((step) => ({ pitch: { step, octave: 5 }, notehead: { shape: "slash" } })),
    });
  });

  it("separates same-line hits with different noteheads into distinct components", () => {
    const xml = percussionScore(`
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type><notehead>x</notehead></note>
    `);
    const result = convertMusicXmlToMnx(xml);
    expect(Object.keys(result.parts[0]!.kit!)).toHaveLength(2);
  });

  it("preserves the written staff row when an octave <transpose> is present", () => {
    // Sibelius-style drum export: written F5 with a +2-octave transpose for
    // playback. The notehead must stay on F5's row, not jump to F7 (14 rows up).
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Percussion</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <clef><sign>percussion</sign></clef>
        <transpose><diatonic>0</diatonic><chromatic>0</chromatic><octave-change>2</octave-change></transpose>
      </attributes>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>4</duration><type>whole</type><notehead>x</notehead></note>
    </measure>
  </part>
</score-partwise>`;
    const result = convertMusicXmlToMnx(xml);
    const part = result.parts[0]!;
    const comp = Object.values(part.kit!)[0]!;
    // diatonic(F5) − G4_DIATONIC = 38 − 32 = 6 (would be 20 if transposed).
    expect(comp.staffPosition).toBe(6);
    // The kit part is not a transposing instrument once converted.
    expect(part.transposition).toBeUndefined();
  });
});
