import assert from "node:assert/strict";
import { loadEngine, LayoutError } from "@viritura/score-engine";

const engine = await loadEngine();
const note = (id, step, octave = 5) => ({
  id,
  duration: { base: "eighth" },
  notes: [{ id: `${id}-note`, pitch: { step, octave } }],
});
const first = {
  ...note("a", "C", 4),
  markings: { staccato: {} },
  slurs: [{ target: "c" }],
};
first.notes[0].ties = [{ target: "b-note" }];
const mnx = {
  mnx: { version: 1, support: { useBeams: true } },
  global: { measures: [{ key: { fifths: 2 }, time: { count: 4, unit: 4 } }] },
  parts: [
    {
      measures: [
        {
          clefs: [{ clef: { sign: "G", staffPosition: -2 } }],
          beams: [{ events: ["a", "b", "c"] }],
          sequences: [
            {
              content: [
                {
                  type: "tuplet",
                  inner: { multiple: 3, duration: { base: "eighth" } },
                  outer: { multiple: 2, duration: { base: "eighth" } },
                  content: [first, note("b", "C", 4), note("c", "E")],
                },
                { duration: { base: "quarter" }, rest: {} },
                { duration: { base: "half" }, notes: [{ pitch: { step: "A", octave: 5 } }] },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const music = await engine.toSvgExcerpt(mnx);
assert.match(music.svg, /<polygon /, "beam");
assert.equal([...music.svg.matchAll(/<path d="M[^"]* C[^"]* C[^"]* Z"/g)].length, 2, "slur and tie");
assert.doesNotMatch(music.svg, /<text|fill="white"|#000000/);
assert.ok(
  music.viewBox.y < 0 && music.viewBox.y + music.viewBox.height > 4,
  "ink extends past both sides of the staff",
);

const countPaths = (svg) => (svg.match(/<path /g) ?? []).length;
const plain = structuredClone(mnx);
const content = plain.parts[0].measures[0].sequences[0].content;
delete content[0].content[0].markings;
assert.equal(countPaths((await engine.toSvgExcerpt(plain)).svg), countPaths(music.svg) - 1, "articulation");
const withoutNumber = structuredClone(mnx);
withoutNumber.parts[0].measures[0].sequences[0].content[0].showNumber = "noNumber";
assert.equal(countPaths((await engine.toSvgExcerpt(withoutNumber)).svg), countPaths(music.svg) - 1, "tuplet number");
const movedRest = structuredClone(mnx);
movedRest.parts[0].measures[0].sequences[0].content[1].rest.staffPosition = 1;
assert.notEqual((await engine.toSvgExcerpt(movedRest)).svg, music.svg, "rest position affects the visible ink");

const clef = await engine.toSvgExcerpt(JSON.stringify(mnx), { include: ["clef"] });
assert.equal(countPaths(clef.svg), 1);
assert.match(clef.svg, /fill="currentColor"/);
assert.ok(clef.viewBox.width < music.viewBox.width);
assert.doesNotMatch(clef.svg, /<line|<polygon|<rect/);

for (const include of ["keySignature", "timeSignature"]) {
  assert.equal(countPaths((await engine.toSvgExcerpt(mnx, { include: [include] })).svg), 2);
}
const staff = await engine.toSvgExcerpt(mnx, { include: ["staffLines"] });
assert.deepEqual(
  [...staff.svg.matchAll(/<line .*?y1="([^"]+)".*?y2="([^"]+)"/g)].map(([, y1, y2]) => [Number(y1), Number(y2)]),
  [
    [0, 0],
    [1, 1],
    [2, 2],
    [3, 3],
    [4, 4],
  ],
);
const barlines = await engine.toSvgExcerpt(mnx, { include: ["barlines"] });
assert.match(barlines.svg, /<line |<rect /);
assert.ok(staff.viewBox.width > music.viewBox.width, "the music crop excludes the full staff span");

const padded = await engine.toSvgExcerpt(mnx, { include: ["clef"], padding: 1.25 });
assert.ok(Math.abs(padded.viewBox.width - clef.viewBox.width - 2) < 0.002);
assert.ok(Math.abs(padded.viewBox.y - clef.viewBox.y + 1) < 0.002);
await assert.rejects(engine.toSvgExcerpt(mnx, { include: [] }), /no visible ink/);
await assert.rejects(engine.toSvgExcerpt({ ...mnx, parts: [mnx.parts[0], mnx.parts[0]] }), LayoutError);

const page = await engine.toSvg(engine.layout(mnx, { pageWidth: 0 }));
assert.match(page, /fill="white"/);
console.log("Packed score-engine exports excerpts and pages in Node without browser globals");
