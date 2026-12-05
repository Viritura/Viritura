import type { DiagnosticCollector } from "@viritura/core";
import type { MnxNoteTab, MnxPitch, MnxStringConfig } from "../types";
import { childElements, childText, findChild, findChildren, notationChild } from "../xmlHelpers";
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
 * When a part also has notation staves, its TAB staff repeats their notes. The
 * string and fret move onto the matching notation notes, and the TAB staff is
 * removed from the part so it isn't imported as a second notation staff.
 *
 * String and fret elsewhere are string indications on ordinary notation, such
 * as a violinist's "sul G", and are left alone.
 */
export function importTablature(
  partEl: Element,
  partIdx: number,
  diagnostics: DiagnosticCollector | undefined,
): ImportedTablature {
  const tabs = new Map<Element, MnxNoteTab>();
  const tunings = new Map<Element, MnxStringConfig>();
  const tabStaves = new Set(
    allAttributes(partEl, "clef")
      .filter((clef) => childText(clef, "sign") === "TAB")
      .map(staffNumber),
  );
  if (tabStaves.size === 0) return { tabs, tunings };

  const staves = Math.max(1, ...allAttributes(partEl, "staves").map((el) => Number(el.textContent)));
  const [tabStaff] = tabStaves;
  if (tabStaves.size > 1 || tabStaff !== staves) {
    diagnostics?.warn(
      `/parts/${partIdx}`,
      "Tablature is imported only from a part's last staff; this part's TAB staff was imported as notation.",
      "musicxml-tablature-staff",
    );
    return { tabs, tunings };
  }

  for (const measureEl of findChildren(partEl, "measure")) {
    for (const details of allAttributes(measureEl, "staff-details")) {
      const config = stringConfig(details);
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
function stringConfig(details: Element): MnxStringConfig | undefined {
  const strings = findChildren(details, "staff-tuning")
    .map((tuning) => ({ line: Number(tuning.getAttribute("line")), pitch: tuningPitch(tuning) }))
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
 * Removes a staff's notes, directions and attributes. Each removed note that
 * advanced time becomes a `<forward>`, so whatever follows keeps its position.
 */
function removeStaff(partEl: Element, staff: number): void {
  for (const measureEl of findChildren(partEl, "measure")) {
    for (const el of childElements(measureEl)) {
      if (el.tagName === "attributes") {
        for (const child of childElements(el)) {
          if (child.getAttribute("number") === String(staff)) el.removeChild(child);
        }
        continue;
      }
      if (childText(el, "staff") !== String(staff)) continue;
      const duration = childText(el, "duration");
      if (el.tagName === "note" && duration !== null && !findChild(el, "chord") && !findChild(el, "grace")) {
        const forward = el.ownerDocument.createElement("forward");
        const durationEl = el.ownerDocument.createElement("duration");
        durationEl.textContent = duration;
        forward.appendChild(durationEl);
        measureEl.replaceChild(forward, el);
      } else {
        measureEl.removeChild(el);
      }
    }
  }
}
