import { compareStaffChangePositions, type RhythmicPosition } from "@viritura/core";
import type { Root as RawScore, Staff, StaffGroup, StaffChange } from "@viritura/core/raw";
import type { RawScoreValidationError } from "./validator";
import {
  compareWholeFractions,
  staffChangeMeasureExtent,
  type TimedPart,
  type WholeFraction,
} from "./staffChangeMeasureExtent";

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : undefined;
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Legacy whole-layout switches require an explicit, authored conversion. */
export function legacyLayoutChangeErrors(json: unknown): RawScoreValidationError[] {
  const errors: RawScoreValidationError[] = [];
  array(object(json)?.["scores"]).forEach((score, scoreIndex) => {
    array(object(score)?.["pages"]).forEach((page, pageIndex) => {
      array(object(page)?.["systems"]).forEach((system, systemIndex) => {
        if (Object.hasOwn(object(system) ?? {}, "layoutChanges")) {
          errors.push({
            pointer: `/scores/${scoreIndex}/pages/${pageIndex}/systems/${systemIndex}/layoutChanges`,
            message:
              "legacy layoutChanges are unsupported; replace them with v61 staffChanges, or use a new system for structural layout changes",
            keyword: "legacy-layout-changes",
          });
        }
      });
    });
  });
  return errors;
}

interface LocatedPosition {
  measure: number;
  position: RhythmicPosition;
}

type StaffNode = { type: "staff"; id?: string } | { type: "group"; content: readonly StaffNode[] };
interface StaffChangeDocument {
  global: {
    measures: readonly {
      id?: string;
      number?: number;
      time?: { count: number; unit: number; display?: string };
      _x?: { viritura?: { senzaMisura?: boolean } };
    }[];
  };
  parts: readonly ({ id?: string } & TimedPart)[];
  layouts?: readonly { id?: string; content: readonly StaffNode[] }[];
  scores?: readonly {
    layout?: string;
    pages?: readonly {
      layout?: string;
      systems: readonly {
        layout?: string;
        measure: string;
        staffChanges?: readonly {
          staff: string;
          start: StaffChange["start"];
          end?: StaffChange["end"];
          sources: readonly { part: string }[];
        }[];
      }[];
    }[];
  }[];
}

function compareLocations(a: LocatedPosition, b: LocatedPosition): number {
  return a.measure - b.measure || compareStaffChangePositions(a.position, b.position);
}

function staffIds(content: readonly StaffNode[]): string[] {
  return content.flatMap((item) =>
    item.type === "group" ? staffIds(item.content) : item.id === undefined ? [] : [item.id],
  );
}

/** Validate staff targets and half-open ranges against each authored system. */
export function validateStaffChanges(score: StaffChangeDocument): RawScoreValidationError[] {
  const errors: RawScoreValidationError[] = [];
  const measures = score.global.measures;
  const measureIndices = new Map(
    measures.flatMap((measure, index) => (measure.id === undefined ? [] : [[measure.id, index] as const])),
  );
  const layouts = new Map(
    (score.layouts ?? []).flatMap((layout) => (layout.id === undefined ? [] : [[layout.id, layout] as const])),
  );
  const partIds = new Set(score.parts.flatMap((part) => (part.id === undefined ? [] : [part.id])));
  let time: { count: number; unit: number } = { count: 4, unit: 4 };
  const times = measures.map((measure) => {
    time = measure.time ?? time;
    return time;
  });
  const extents = new Map<number, WholeFraction>();
  const error = (pointer: string, message: string, keyword = "staff-change") =>
    errors.push({ pointer, message, keyword });

  score.scores?.forEach((definition, scoreIndex) => {
    const systems = (definition.pages ?? []).flatMap((page, pageIndex) =>
      page.systems.map((system, systemIndex) => ({
        system,
        layout: system.layout ?? page.layout ?? definition.layout,
        pointer: `/scores/${scoreIndex}/pages/${pageIndex}/systems/${systemIndex}`,
        start: measureIndices.get(system.measure),
      })),
    );
    systems.forEach(({ system, layout, pointer, start }, systemIndex) => {
      if (!system.staffChanges?.length) return;
      const end =
        systems
          .slice(systemIndex + 1)
          .map((next) => next.start)
          .find((next) => next !== undefined) ?? measures.length;
      const targetIds = layout === undefined ? [] : staffIds(layouts.get(layout)?.content ?? []);
      if (start === undefined)
        error(
          `${pointer}/measure`,
          "staffChanges require a system start that references a global measure",
          "reference",
        );
      const ranges = new Map<string, { start: LocatedPosition; end?: LocatedPosition; pointer: string }[]>();

      function locate(value: StaffChange["start"], field: string, isEnd: boolean): LocatedPosition | undefined {
        const index = measureIndices.get(value.measure);
        if (index === undefined || start === undefined || index < start || index >= end) {
          error(field, "must reference a position inside the containing system", "range");
          return undefined;
        }
        const position: RhythmicPosition = { ...value.position, fraction: value.position.fraction as [number, number] };
        try {
          compareStaffChangePositions(position, position);
        } catch (reason) {
          if (!(reason instanceof RangeError)) throw reason;
          error(`${field}/position`, reason.message, "range");
          return undefined;
        }
        const meter = times[index];
        const openMeter =
          measures[index]?._x?.viritura?.senzaMisura || measures[index]?.time?.display === "senzaMisura";
        if (meter) {
          const [numerator, denominator] = position.fraction;
          let extent = extents.get(index);
          if (!extent) {
            try {
              extent = staffChangeMeasureExtent(
                score.parts,
                index,
                meter,
                index === 0 && measures[index]?.number === 0,
                !!openMeter,
              );
            } catch (reason) {
              if (!(reason instanceof RangeError)) throw reason;
              error(`${field}/position`, reason.message, "range");
              return undefined;
            }
            extents.set(index, extent);
          }
          const comparison = compareWholeFractions(
            { numerator: BigInt(numerator), denominator: BigInt(denominator) },
            extent,
          );
          if (comparison > 0 || (!isEnd && comparison === 0)) {
            error(`${field}/position`, "must lie within its measure", "range");
            return undefined;
          }
        }
        return { measure: index, position };
      }

      system.staffChanges.forEach((change, changeIndex) => {
        const changePointer = `${pointer}/staffChanges/${changeIndex}`;
        if (targetIds.filter((id) => id === change.staff).length !== 1) {
          error(
            `${changePointer}/staff`,
            `must uniquely identify a staff in this system's layout ('${change.staff}')`,
            "reference",
          );
        }
        if (change.sources.length === 0) {
          error(`${changePointer}/sources`, "must contain at least one source", "minItems");
        }
        change.sources.forEach((source, sourceIndex) => {
          if (!partIds.has(source.part)) {
            error(
              `${changePointer}/sources/${sourceIndex}/part`,
              `must reference an existing part ('${source.part}')`,
              "reference",
            );
          }
        });
        const from = locate(change.start, `${changePointer}/start`, false);
        const until = change.end ? locate(change.end, `${changePointer}/end`, true) : undefined;
        if (from && until && compareLocations(from, until) >= 0) {
          error(`${changePointer}/end`, "must be later than start", "range");
        } else if (from && (!change.end || until)) {
          const list = ranges.get(change.staff) ?? [];
          list.push({ start: from, ...(until ? { end: until } : {}), pointer: changePointer });
          ranges.set(change.staff, list);
        }
      });
      for (const list of ranges.values()) {
        list.sort((a, b) => compareLocations(a.start, b.start));
        for (let index = 1; index < list.length; index += 1) {
          const previous = list[index - 1]!;
          const current = list[index]!;
          if (!previous.end || compareLocations(previous.end, current.start) > 0) {
            error(current.pointer, "staff-change ranges for the same staff must not overlap", "overlap");
          }
        }
      }
    });
  });
  return errors;
}

export function validateLabelReferences(score: RawScore): RawScoreValidationError[] {
  const errors: RawScoreValidationError[] = [];
  const targetIds = new Set([
    ...score.parts.flatMap((part) => (part.id === undefined ? [] : [part.id])),
    ...(score.performers ?? []).flatMap((performer) => (performer.id === undefined ? [] : [performer.id])),
  ]);

  function check(reference: Staff["labelRef"], pointer: string): void {
    if (reference?.target !== undefined && !targetIds.has(reference.target)) {
      errors.push({
        pointer: `${pointer}/target`,
        message: `must reference a part or performer ('${reference.target}' was not found)`,
        keyword: "reference",
      });
    }
  }

  function visit(content: (Staff | StaffGroup)[], pointer: string): void {
    content.forEach((item, index) => {
      const itemPointer = `${pointer}/${index}`;
      check(item.labelRef, `${itemPointer}/labelRef`);
      if (item.type === "group") {
        visit(item.content, `${itemPointer}/content`);
      } else {
        item.sources.forEach((source, sourceIndex) => {
          check(source.labelRef, `${itemPointer}/sources/${sourceIndex}/labelRef`);
        });
      }
    });
  }

  score.layouts?.forEach((layout, index) => visit(layout.content, `/layouts/${index}/content`));
  score.scores?.forEach((definition, scoreIndex) =>
    definition.pages?.forEach((page, pageIndex) =>
      page.systems.forEach((system, systemIndex) =>
        system.staffChanges?.forEach((change, changeIndex) =>
          change.sources.forEach((source, sourceIndex) =>
            check(
              source.labelRef,
              `/scores/${scoreIndex}/pages/${pageIndex}/systems/${systemIndex}/staffChanges/${changeIndex}/sources/${sourceIndex}/labelRef`,
            ),
          ),
        ),
      ),
    ),
  );
  return errors;
}
