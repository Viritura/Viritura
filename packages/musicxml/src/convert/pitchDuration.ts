import { TYPE_MAP, CLEF_POSITIONS, DURATION_FROM_FRACTION } from "../constants";
import { Fraction } from "../fraction";
import { childText, findChild, findChildren } from "../xmlHelpers";
import type { MnxClef, MnxDuration, MnxPitch, MnxPositionedClef, MnxRhythmicPosition } from "../types";
import { normalizeMusicXmlColor } from "./colors";
import { durationFraction } from "./durationFraction";

/**
 * MusicXML `<transpose>` interval: written + interval = sounding.
 * For Bb clarinet: { halfSteps: -2, staffDistance: -1, octaveChange: 0 }.
 */
export interface TransposeInterval {
  halfSteps: number;
  staffDistance: number;
  octaveChange: number;
}

const STEPS = ["C", "D", "E", "F", "G", "A", "B"] as const;
const STEP_TO_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function convertNoteType(mxmlType: string, dots: number): MnxDuration {
  const base = TYPE_MAP[mxmlType] ?? mxmlType;
  const result: MnxDuration = { base };
  if (dots > 0) result.dots = dots;
  return result;
}

export function convertPitch(pitchEl: Element, transpose?: TransposeInterval): MnxPitch {
  const step = childText(pitchEl, "step") ?? "C";
  const octave = parseInt(childText(pitchEl, "octave") ?? "4", 10);
  const alterText = childText(pitchEl, "alter");
  const alter = alterText !== null ? Math.round(parseFloat(alterText)) : 0;
  const written: MnxPitch = { step, octave };
  if (alter !== 0) written.alter = alter;
  if (!transpose) return written;
  return transposeWrittenToSounding(written, transpose);
}

/** MIDI note number for a natural pitch (no alter). */
function naturalMidi(step: string, octave: number): number {
  return (octave + 1) * 12 + (STEP_TO_PC[step] ?? 0);
}

/**
 * Convert a written pitch from MusicXML into the sounding pitch MNX expects
 * to store. MNX stores sounding pitches and uses `part.transposition` to tell
 * the renderer how to reverse-transpose for "written" view.
 *
 * Reference: MusicXML 4.0 spec, `<transpose>`:
 *   written-pitch + chromatic semitones (+ 12 * octave-change) = sounding-pitch.
 *   Diatonic gives the staff-step distance (signed).
 */
export function transposeWrittenToSounding(written: MnxPitch, t: TransposeInterval): MnxPitch {
  const writtenStepIdx = STEPS.indexOf(written.step as (typeof STEPS)[number]);
  if (writtenStepIdx < 0) return written;

  const totalSteps = writtenStepIdx + t.staffDistance + written.octave * 7;
  const newStepIdx = ((totalSteps % 7) + 7) % 7;
  const newOctaveBase = Math.floor(totalSteps / 7);
  const newOctave = newOctaveBase + t.octaveChange;
  const newStep = STEPS[newStepIdx]!;

  const writtenMidi = naturalMidi(written.step, written.octave) + (written.alter ?? 0);
  const soundingMidi = writtenMidi + t.halfSteps + 12 * t.octaveChange;
  const newAlter = soundingMidi - naturalMidi(newStep, newOctave);

  const result: MnxPitch = { step: newStep, octave: newOctave };
  if (newAlter !== 0) result.alter = newAlter;
  return result;
}

function convertClef(sign: string, line: string, octaveChange?: string | null): MnxClef {
  const key = `${sign}-${line}`;
  let position = CLEF_POSITIONS[key];
  if (position === undefined) {
    position = (parseInt(line, 10) - 3) * 2;
  }
  const clef: MnxClef = { sign, staffPosition: position };
  if (octaveChange) {
    const oc = parseInt(octaveChange, 10);
    if (oc !== 0) clef.octave = oc;
  }
  return clef;
}

/**
 * Convert a MusicXML `<clef>` element into an MNX positioned clef. `position`
 * is the rhythmic offset from the measure start; pass it for mid-measure clef
 * changes and omit it for measure-initial clefs (which MNX leaves unpositioned).
 */
export function clefFromElement(c: Element, position?: MnxRhythmicPosition): MnxPositionedClef {
  const sign = childText(c, "sign") ?? "G";
  const line = childText(c, "line") ?? "2";
  const octaveChange = childText(c, "clef-octave-change");
  const clefStaff = c.getAttribute("number");

  let clef: MnxClef;
  if (sign === "percussion") {
    // Native MNX percussion clef (clef-sign "P"); no glyph override needed.
    clef = { sign: "P", staffPosition: 0 };
  } else if (sign === "TAB") {
    // No Viritura implementation for TAB — always fall back to G clef.
    clef = convertClef("G", "2", null);
  } else {
    clef = convertClef(sign, line, octaveChange);
  }

  const result: MnxPositionedClef = { clef };
  const color = normalizeMusicXmlColor(c.getAttribute("color"));
  if (color) result.clef.color = color;
  // MusicXML `print-object="no"` hides the clef glyph without affecting the
  // pitch reference notes use; maps to native MNX `clef.hide`.
  if (c.getAttribute("print-object") === "no") result.clef.hide = true;
  if (clefStaff) result.staff = parseInt(clefStaff, 10);
  if (position) result.position = position;
  return result;
}

export function displayPitchToStaffPosition(step: string, octave: number, clef: MnxClef): number | undefined {
  const stepIndex = STEPS.indexOf(step as (typeof STEPS)[number]);
  if (stepIndex < 0 || !Number.isInteger(octave)) return undefined;
  const reference = clef.sign === "F" ? 3 * 7 + 3 : clef.sign === "C" || clef.sign === "P" ? 4 * 7 : 4 * 7 + 4;
  return clef.staffPosition + (octave * 7 + stepIndex - (reference + (clef.octave ?? 0) * 7));
}

function fractionToDuration(frac: Fraction): MnxDuration {
  return DURATION_FROM_FRACTION[frac.key()] ?? { base: "whole" };
}

export function makePosition(frac: Fraction): MnxRhythmicPosition {
  return { fraction: frac.toMnxFraction() };
}

export function computeNoteDuration(noteEl: Element, divisions: number): { durObj: MnxDuration; advance: Fraction } {
  const noteType = findChild(noteEl, "type");
  const dots = findChildren(noteEl, "dot").length;
  const durEl = findChild(noteEl, "duration");
  const advance = durEl ? durationFraction(Number(durEl.textContent ?? "0"), divisions) : Fraction.ZERO;

  let durObj: MnxDuration;
  if (noteType) {
    durObj = convertNoteType(noteType.textContent ?? "quarter", dots);
  } else if (durEl) {
    durObj = fractionToDuration(advance);
  } else {
    durObj = { base: "quarter" };
  }

  return { durObj, advance };
}
