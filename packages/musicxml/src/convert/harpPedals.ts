import {
  HARP_PEDAL_LETTERS,
  type DiagnosticCollector,
  type HarpPedalAlter,
  type HarpPedalLetter,
  type HarpPedalSetting,
  type TextContent,
} from "@viritura/core";
import { childText, findChildren } from "../xmlHelpers";
import type { MnxPartMeasure, MnxRhythmicPosition } from "../types";
import type { IdGenerator } from "./idGenerator";

type PartialTuning = Partial<Record<HarpPedalLetter, HarpPedalAlter>>;

/** One MusicXML `<harp-pedals>` diagram, which may list only some pedals. */
export interface HarpPedalEvent {
  tuning: PartialTuning;
  position: MnxRhythmicPosition;
  staff?: number;
  placement?: "above" | "below";
}

type RawHarpPedalSetting = Omit<HarpPedalSetting, "tuning" | "position"> & {
  position: { fraction: number[] };
  tuning: Record<HarpPedalLetter, HarpPedalAlter>;
};

export interface UnresolvedHarpPedals {
  text: TextContent;
  position: MnxRhythmicPosition;
  staff?: number;
  placement?: "above" | "below";
}

const LETTERS = new Set<string>(HARP_PEDAL_LETTERS);
const ACCIDENTALS: Record<HarpPedalAlter, string> = { [-1]: "♭", 0: "♮", 1: "♯" };

export function parseHarpPedals(
  el: Element,
  position: MnxRhythmicPosition,
  staff: number | undefined,
  placement: string | null,
  diagnostics: DiagnosticCollector | undefined,
): HarpPedalEvent {
  const tuning: PartialTuning = {};
  for (const entry of findChildren(el, "pedal-tuning")) {
    const step = childText(entry, "pedal-step")?.trim().toUpperCase() ?? "";
    const alter = Number(childText(entry, "pedal-alter")?.trim() ?? "NaN");
    if (!LETTERS.has(step) || (alter !== -1 && alter !== 0 && alter !== 1)) {
      diagnostics?.warn(
        "/direction/harp-pedals",
        `Harp pedal tuning "${step}" with alter "${childText(entry, "pedal-alter") ?? ""}" is not a double-action harp pedal position; ignored`,
        "musicxml-harp-pedals",
      );
      continue;
    }
    tuning[step as HarpPedalLetter] = alter;
  }
  return {
    tuning,
    position: { fraction: position.fraction },
    ...(staff !== undefined && staff > 1 ? { staff } : {}),
    ...(placement === "above" || placement === "below" ? { placement } : {}),
  };
}

/**
 * Builds full Viritura pedal snapshots from MusicXML diagrams. MusicXML may
 * list only the pedals that change, so missing pedals inherit the part's last
 * known tuning. A setting is emitted only once all seven pedals are known; an
 * unknown starting tuning is never invented.
 */
export class HarpPedalImport {
  private readonly known: PartialTuning = {};
  private readonly settings = new Map<number, RawHarpPedalSetting[]>();
  private reportedIncomplete = false;

  constructor(
    private readonly ids: IdGenerator,
    private readonly partIndex: number,
    private readonly diagnostics: DiagnosticCollector | undefined,
  ) {}

  /** Returns staff text preserving a diagram whose full tuning is still unknown. */
  accept(measureIndex: number, event: HarpPedalEvent): UnresolvedHarpPedals | undefined {
    const listed = Object.keys(event.tuning).length;
    if (listed === 0) return undefined;
    Object.assign(this.known, event.tuning);
    const tuning = this.completeTuning();
    if (!tuning) {
      if (!this.reportedIncomplete) {
        this.diagnostics?.warn(
          `/parts/${this.partIndex}/measures/${measureIndex}/_x/viritura/harpPedals`,
          "Partial harp pedal diagram has no known setting for the remaining pedals; kept as text until all seven are known",
          "musicxml-harp-pedals",
        );
        this.reportedIncomplete = true;
      }
      const names = HARP_PEDAL_LETTERS.flatMap((letter) => {
        const alter = event.tuning[letter];
        return alter === undefined ? [] : [`${letter}${ACCIDENTALS[alter]}`];
      });
      return {
        text: [{ text: names.join(" ") }],
        position: event.position,
        ...(event.staff !== undefined ? { staff: event.staff } : {}),
        ...(event.placement ? { placement: event.placement } : {}),
      };
    }
    const measureSettings = this.settings.get(measureIndex) ?? [];
    this.settings.set(measureIndex, measureSettings);
    const [numerator, denominator] = event.position.fraction;
    const existing = measureSettings.find(
      ({ position }) => position.fraction[0]! * denominator! === numerator! * position.fraction[1]!,
    );
    if (existing) {
      // Duplicate diagrams at one instant (for example one per staff) merge.
      existing.tuning = tuning;
      return undefined;
    }
    measureSettings.push({
      id: this.ids.next("harp-pedals"),
      position: { fraction: [...event.position.fraction] },
      tuning,
      ...(event.staff !== undefined ? { staff: event.staff } : {}),
      ...(event.placement ? { placement: event.placement } : {}),
      ...(listed < HARP_PEDAL_LETTERS.length ? { display: "changes" as const } : {}),
    });
    return undefined;
  }

  write(measures: MnxPartMeasure[], staves = 1): void {
    for (const [measureIndex, harpPedals] of this.settings) {
      const measure = measures[measureIndex];
      if (!measure) continue;
      // Empty declared staves are clamped away, so a diagram on one moves to the nearest kept staff.
      for (const setting of harpPedals)
        if (setting.staff !== undefined && setting.staff > staves) {
          if (staves > 1) setting.staff = staves;
          else delete setting.staff;
        }
      measure._x = { viritura: { ...measure._x?.viritura, harpPedals } };
    }
  }

  private completeTuning(): Record<HarpPedalLetter, HarpPedalAlter> | undefined {
    if (!HARP_PEDAL_LETTERS.every((letter) => this.known[letter] !== undefined)) return undefined;
    return Object.fromEntries(HARP_PEDAL_LETTERS.map((letter) => [letter, this.known[letter]!])) as Record<
      HarpPedalLetter,
      HarpPedalAlter
    >;
  }
}
