/**
 * Round-trip parity test for the schema-blind Y.Doc projection.
 *
 * Loads every shipped MNX example score, projects it into a fresh Y.Doc,
 * reads it back into plain JSON, and asserts deep equality with the
 * original. If this passes for every curated notation fixture, the schema-blind structural
 * walker is lossless on the actual MNX corpus.
 */

import { readdirSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { projectJsonIntoYDoc, readJsonFromYDoc } from "../yProjection";

const here = dirname(fileURLToPath(import.meta.url));
const scoresDir = resolve(here, "../../../../mnx/fixtures/notation");

const mnxFiles = readdirSync(scoresDir).filter((f) => f.endsWith(".mnx"));

describe("yProjection round-trip (schema-blind walker)", () => {
  it("transports full part-wide harp pedal snapshots without conflating piano pedals", () => {
    const original = {
      parts: [
        {
          measures: [
            {
              _x: {
                viritura: {
                  harpPedals: [
                    {
                      id: "harp-setting",
                      position: { fraction: [1, 2] },
                      tuning: { D: -1, C: 0, B: -1, E: -1, F: 0, G: 0, A: -1 },
                      source: "calculated",
                      staff: 2,
                    },
                  ],
                },
              },
            },
          ],
        },
      ],
    };
    const sender = new Y.Doc();
    projectJsonIntoYDoc(original, sender);
    const receiver = new Y.Doc();
    Y.applyUpdate(receiver, Y.encodeStateAsUpdate(sender));
    expect(readJsonFromYDoc(receiver)).toEqual(original);
  });

  it("found MNX example files", () => {
    expect(mnxFiles.length).toBeGreaterThan(0);
  });

  for (const file of mnxFiles) {
    it(`round-trips ${file}`, () => {
      const raw = readFileSync(resolve(scoresDir, file), "utf8");
      const original = JSON.parse(raw) as Record<string, unknown>;

      const ydoc = new Y.Doc();
      projectJsonIntoYDoc(original, ydoc);
      const decoded = readJsonFromYDoc(ydoc);

      expect(decoded).toEqual(original);
    });
  }

  it("encodes / decodes via the Yjs wire format losslessly", () => {
    // Prove that the Y.Doc itself (not just the in-process containers)
    // round-trips: encode → applyUpdate to a fresh doc → read back.
    const file = mnxFiles[0]!;
    const original = JSON.parse(readFileSync(resolve(scoresDir, file), "utf8")) as Record<string, unknown>;

    const sender = new Y.Doc();
    projectJsonIntoYDoc(original, sender);
    const update = Y.encodeStateAsUpdate(sender);

    const receiver = new Y.Doc();
    Y.applyUpdate(receiver, update);
    const decoded = readJsonFromYDoc(receiver);

    expect(decoded).toEqual(original);
  });

  it("transports native ramp ratios, curves and their independently printed text", () => {
    const original = {
      global: {
        measures: [
          {
            id: "m0",
            _x: {
              viritura: {
                gradualTempo: {
                  position: { fraction: [0, 1] },
                  end: { measure: "m0", position: { fraction: [1, 1] } },
                  endRatio: 0.8,
                  curve: "smooth",
                  systemTextId: "label",
                },
                systemText: [{ id: "label", text: [{ text: "rit." }], position: { fraction: [0, 1] } }],
              },
            },
          },
        ],
      },
    };
    const sender = new Y.Doc();
    const receiver = new Y.Doc();
    try {
      projectJsonIntoYDoc(original, sender);
      Y.applyUpdate(receiver, Y.encodeStateAsUpdate(sender));
      expect(readJsonFromYDoc(receiver)).toEqual(original);
      original.global.measures[0]!._x.viritura.gradualTempo.endRatio = 1.2;
      original.global.measures[0]!._x.viritura.gradualTempo.curve = "early";
      projectJsonIntoYDoc(original, sender);
      Y.applyUpdate(receiver, Y.encodeStateAsUpdate(sender));
      expect(readJsonFromYDoc(receiver)).toEqual(original);
    } finally {
      sender.destroy();
      receiver.destroy();
    }
  });
});
