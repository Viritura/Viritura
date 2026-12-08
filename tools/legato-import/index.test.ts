import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMnx } from "../../packages/format/src/index.ts";
import { collectScoreEventSpans } from "../../packages/core/src/index.ts";
import { importLegatoMusicXml } from "./index.ts";

const xml = `<?xml version="1.0"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Test</part-name></score-part></part-list>
  <part id="P1">
    <measure number="0" implicit="yes">
      <attributes>
        <divisions>4</divisions><key><fifths>1</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch>
        <duration>4</duration><type>quarter</type><tie type="start"/>
        <notations><tied type="start"/></notations>
      </note>
    </measure>
    <measure number="1">
      <note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch>
        <duration>16</duration><type>whole</type><tie type="stop"/>
        <notations><tied type="stop"/></notations>
      </note>
    </measure>
  </part>
</score-partwise>`;

test("imports an ABC-converter-shaped score without losing pickup, pitch, duration or tie", () => {
  const result = importLegatoMusicXml(xml);
  assert.equal(result.report.parts, 1);
  assert.equal(result.report.measures, 2);
  assert.equal(result.report.mainNotes, 2);
  assert.deepEqual(result.report.diagnostics, []);
  const score = parseMnx(result.document);
  assert.equal(score.global.measures[0]?.number, 0);
  const spans = collectScoreEventSpans(score).flat();
  assert.deepEqual(
    spans.map((span) => span.duration),
    [1, 4],
  );
  const first = spans[0]?.event?.notes?.[0];
  const second = spans[1]?.event?.notes?.[0];
  assert.deepEqual(first?.pitch, { step: "F", alter: 1, octave: 4 });
  assert.ok(first?.ties?.some((tie) => tie.target === second?.id));
});

test("rejects empty or non-score output instead of declaring import success", () => {
  assert.throws(() => importLegatoMusicXml("<score-partwise><part-list/></score-partwise>"), /no importable music/);
  assert.throws(() => importLegatoMusicXml("<html><body>conversion failed</body></html>"), /no importable music/);
});

test("warns when an excerpt has no inherited meter rather than claiming faithful editor import", () => {
  const result = importLegatoMusicXml(xml.replace("<time><beats>4</beats><beat-type>4</beat-type></time>", ""));
  assert.equal(result.report.status, "unreviewed");
  assert.ok(result.report.diagnostics.some((entry) => entry.code === "missing-initial-meter"));
  assert.equal(result.document.global.measures[0]?.time, undefined);
});
