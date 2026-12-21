import type { KitNote, Note, Part, Score, Transposition } from "@viritura/core";
import type { ExportPart, PartPlan, XmlInstrument } from "./types";
import { performerPartName } from "./performers";
import { compare, divide, rational, type Rational } from "./rhythm";
import { node, type XmlContext, type XmlElement } from "./xml";

/**
 * One score instrument per pitched part and per kit component. Numbering
 * starts at `I0` when the first part is pitched and `I1` for a kit.
 */
export function xmlInstruments(score: Score, selected: ExportPart): XmlInstrument[] {
  let next = selected.members[0]?.kit ? 1 : 0;
  return selected.members.flatMap((part): XmlInstrument[] => {
    if (part.kit) {
      return Object.entries(part.kit).map(([kitComponent, component]) => ({
        id: `${selected.xmlId}-I${next++}`,
        name: component.name ?? part.name,
        part,
        kitComponent,
        unpitched: component.sound ? score.global.sounds?.[component.sound]?.midiNumber : undefined,
      }));
    }
    const ext = part._x?.viritura;
    return [
      {
        id: `${selected.xmlId}-I${next++}`,
        name: part.name,
        part,
        sound: ext?.instrumentId,
        program: ext?.midiProgram,
      },
    ];
  });
}

export function partListEntry(context: XmlContext, plan: PartPlan): XmlElement {
  const { selection: selected, instruments: list } = plan;
  const { name, shortName } = performerPartName(selected);
  const midi = list.filter((instrument) => instrument.program !== undefined || instrument.unpitched !== undefined);
  for (const instrument of midi) {
    if (
      [instrument.program, instrument.unpitched].some(
        (value) => value !== undefined && (!Number.isInteger(value) || value < 0 || value > 127),
      )
    ) {
      throw new Error("Instrument MIDI numbers must be in the range 0–127.");
    }
  }
  return node(
    context,
    "score-part",
    [
      node(context, "part-name", name, {
        "print-object": selected.nameVisible ? undefined : "no",
      }),
      shortName
        ? node(context, "part-abbreviation", shortName, {
            "print-object": selected.abbreviationVisible ? undefined : "no",
          })
        : undefined,
      ...list.map((instrument) =>
        node(
          context,
          "score-instrument",
          [
            node(context, "instrument-name", instrument.name),
            instrument.sound ? node(context, "instrument-sound", instrument.sound) : undefined,
          ],
          { id: instrument.id },
        ),
      ),
      ...midi.map((instrument) =>
        node(
          context,
          "midi-instrument",
          [
            instrument.unpitched !== undefined ? node(context, "midi-channel", 10) : undefined,
            instrument.program !== undefined ? node(context, "midi-program", instrument.program + 1) : undefined,
            instrument.unpitched !== undefined ? node(context, "midi-unpitched", instrument.unpitched + 1) : undefined,
          ],
          { id: instrument.id },
        ),
      ),
    ],
    { id: selected.xmlId },
  );
}

export function sourcePosition(plan: PartPlan, mi: number, staff: number, position: Rational): Rational {
  const ratio = plan.measures[mi]!.staffMeters.get(staff)?.ratioToGlobal;
  return ratio ? divide(position, rational(ratio.num, ratio.den)) : position;
}

/** The MNX part a MusicXML part is playing at a point: its only part, or a performer's active part. */
export function instrumentAt(plan: PartPlan, mi: number, position: Rational): Part {
  let active = plan.initialPart;
  for (const located of plan.instrumentChanges) {
    if (
      located.measureIndex > mi ||
      (located.measureIndex === mi && compare(rational(...located.position), position) > 0)
    )
      break;
    active = located.part;
  }
  return active;
}

export function displayTransposition(part: Part, useWritten: boolean): Transposition | undefined {
  const transposition = part.transposition;
  const interval = transposition?.interval;
  const octaveOnly = interval && interval.halfSteps % 12 === 0 && interval.staffDistance % 7 === 0;
  if (useWritten) return transposition ?? { interval: { staffDistance: 0, halfSteps: 0 } };
  return octaveOnly && transposition?.prefersWrittenPitches ? transposition : undefined;
}

export function changesTransposition(previous: Part, next: Part): boolean {
  return JSON.stringify(previous.transposition) !== JSON.stringify(next.transposition);
}

export function instrumentNoteId(plan: PartPlan, note: Note | KitNote, part: Part): string {
  const component = "kitComponent" in note ? note.kitComponent : undefined;
  const instrument = plan.instruments.find(
    (candidate) => candidate.part === part && candidate.kitComponent === component,
  );
  if (!instrument) throw new Error(`Unknown percussion component "${component}".`);
  return instrument.id;
}
