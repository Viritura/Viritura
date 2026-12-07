import type { DiagnosticCollector } from "@viritura/core";
import type { MnxNoteTab, MnxPitch, MnxStringConfig } from "../types";
import { childElements, childText, findChild, findChildren, notationChild } from "../xmlHelpers";
import { type TransposeInterval, transposeWrittenToSounding } from "./pitchDuration";
import { sourceNoteLocations } from "./pitchTimeline";

export interface ImportedTablature {
  /** String and fret per source `<note>`. */
  tabs: ReadonlyMap<Element, MnxNoteTab>;
  /** Tuning per source `<measure>` that declares one. */
  tunings: ReadonlyMap<Element, MnxStringConfig>;
}

/**
 * MusicXML draws tablature as a staff of its own: a TAB clef, the tuning in
 * `<staff-details>`, and each note's string and fret in `<technical>`. MNX
 * keeps tablature on the part's notes (`tab`) and measures (`stringConfigs`),
 * and the reader draws the TAB staff from them.
 *
 * When a part also has notation staves, its TAB staff repeats their notes, all
 * of them or only the passages that need fingering. The string and fret move
 * onto the matching notation notes, and the TAB staff is removed from the part
 * so it isn't imported as a second notation staff.
 *
 * The tuning is in the same pitch space as the notes, so it takes the part's
 * transposition to sounding pitch as they do.
 *
 * String and fret elsewhere are string indications on ordinary notation, such
 * as a violinist's "sul G", and are left alone.
 */
export function importTablature(
  partEl: Element,
  partIdx: number,
  transpose: TransposeInterval | undefined,
  diagnostics: DiagnosticCollector | undefined,
): ImportedTablature {
  const tabs = new Map<Element, MnxNoteTab>();
  const tunings = new Map<Element, MnxStringConfig>();
  const [tabStaff, ...otherTabStaves] = new Set(
    allAttributes(partEl, "clef")
      .filter((clef) => childText(clef, "sign") === "TAB")
      .map(staffNumber),
  );
  if (tabStaff === undefined) return { tabs, tunings };
  if (otherTabStaves.length > 0) {
    diagnostics?.warn(
      `/parts/${partIdx}`,
      "A part with more than one TAB staff keeps them as notation.",
      "musicxml-tablature-staff",
    );
    return { tabs, tunings };
  }
  const staves = Math.max(1, ...allAttributes(partEl, "staves").map((el) => Number(el.textContent)));

  for (const measureEl of findChildren(partEl, "measure")) {
    for (const details of allAttributes(measureEl, "staff-details")) {
      const config = stringConfig(details, transpose);
      if (config && staffNumber(details) === tabStaff) tunings.set(measureEl, config);
    }
  }

  const located = sourceNoteLocations(partEl);
  if (staves === 1) {
    for (const { note } of located) {
      const tab = noteTab(note);
      if (tab) tabs.set(note, tab);
    }
    return { tabs, tunings };
  }

  const pending = new Map<string, MnxNoteTab[]>();
  const key = (location: (typeof located)[number]): string =>
    [
      location.measure,
      location.position.key(),
      findChild(location.note, "grace") !== null,
      JSON.stringify(pitchOf(location.note)),
    ].join("|");
  for (const location of located) {
    const tab = location.staff === tabStaff ? noteTab(location.note) : undefined;
    if (tab) pending.set(key(location), [...(pending.get(key(location)) ?? []), tab]);
  }
  for (const location of located) {
    if (location.staff === tabStaff) continue;
    const tab = pending.get(key(location))?.shift();
    if (tab) tabs.set(location.note, tab);
  }
  const unmatched = [...pending.values()].flat().length;
  if (unmatched > 0) {
    diagnostics?.warn(
      `/parts/${partIdx}`,
      `${unmatched} tablature note(s) matched no notation note at the same time and pitch and were dropped.`,
      "musicxml-tablature-unmatched",
    );
  }
  removeStaff(partEl, tabStaff);
  return { tabs, tunings };
}

function allAttributes(parent: Element, tag: string): Element[] {
  const measures = parent.tagName === "measure" ? [parent] : findChildren(parent, "measure");
  return measures.flatMap((measure) =>
    findChildren(measure, "attributes").flatMap((attributes) => findChildren(attributes, tag)),
  );
}

function staffNumber(el: Element): number {
  return Number(el.getAttribute("number") ?? "1");
}

/** MusicXML numbers strings from the lowest staff line up; MNX lists them from the top. */
function stringConfig(details: Element, transpose: TransposeInterval | undefined): MnxStringConfig | undefined {
  const strings = findChildren(details, "staff-tuning")
    .map((tuning) => {
      const written = tuningPitch(tuning);
      return {
        line: Number(tuning.getAttribute("line")),
        pitch: transpose ? transposeWrittenToSounding(written, transpose) : written,
      };
    })
    .sort((a, b) => b.line - a.line)
    .map(({ pitch }) => ({ pitch }));
  return strings.length > 0 ? { strings } : undefined;
}

function tuningPitch(tuning: Element): MnxPitch {
  const alter = Number(childText(tuning, "tuning-alter") ?? "0");
  return {
    step: childText(tuning, "tuning-step") ?? "C",
    octave: Number(childText(tuning, "tuning-octave") ?? "4"),
    ...(alter === 0 ? {} : { alter }),
  };
}

function noteTab(note: Element): MnxNoteTab | undefined {
  const technical = notationChild(note, "technical");
  const string = technical && childText(technical, "string");
  if (!string) return undefined;
  const fret = childText(technical, "fret");
  return { string: Number(string), ...(fret === null ? {} : { fret: Number(fret) }) };
}

function pitchOf(note: Element): (string | null)[] {
  const pitch = findChild(note, "pitch");
  return pitch ? ["step", "alter", "octave"].map((tag) => childText(pitch, tag)) : [];
}

/**
 * Removes a staff's notes, directions and attributes, and renumbers the staves
 * after it. Each stretch of removed elements, together with the `<backup>`s
 * around it, becomes its net time shift, so whatever follows keeps its
 * position without the removed staff's voices leaving empty filler behind.
 */
function removeStaff(partEl: Element, staff: number): void {
  for (const measureEl of findChildren(partEl, "measure")) {
    let stretch: Element[] = [];
    for (const el of [...childElements(measureEl), null]) {
      if (el && (el.tagName === "backup" || staffNumberOf(el) === staff)) {
        stretch.push(el);
        continue;
      }
      if (stretch.some((removed) => removed.tagName !== "backup")) replaceStretch(measureEl, stretch, el);
      stretch = [];
      if (el) renumberStaves(el, staff);
    }
  }
}

function staffNumberOf(el: Element): number | undefined {
  const staff = childText(el, "staff");
  return staff === null ? undefined : Number(staff);
}

function replaceStretch(measureEl: Element, stretch: Element[], before: Element | null): void {
  const shift = stretch.reduce((total, el) => total + timeShift(el), 0);
  for (const el of stretch) measureEl.removeChild(el);
  if (shift === 0) return;
  const cursor = measureEl.ownerDocument.createElement(shift < 0 ? "backup" : "forward");
  const duration = measureEl.ownerDocument.createElement("duration");
  duration.textContent = String(Math.abs(shift));
  cursor.appendChild(duration);
  measureEl.insertBefore(cursor, before);
}

function timeShift(el: Element): number {
  const duration = Number(childText(el, "duration") ?? "0");
  if (el.tagName === "backup") return -duration;
  if (el.tagName === "forward") return duration;
  if (el.tagName === "note" && !findChild(el, "chord") && !findChild(el, "grace")) return duration;
  return 0;
}

function renumberStaves(el: Element, removed: number): void {
  const staffEl = findChild(el, "staff");
  const staff = staffNumberOf(el);
  if (staffEl && staff !== undefined && staff > removed) staffEl.textContent = String(staff - 1);
  if (el.tagName !== "attributes") return;
  for (const child of childElements(el)) {
    const number = Number(child.getAttribute("number"));
    if (number === removed) el.removeChild(child);
    else if (number > removed) child.setAttribute("number", String(number - 1));
  }
}
