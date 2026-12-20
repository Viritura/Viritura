import type { InstrumentNameDisplayPolicy, LayoutContent, LayoutStaff, ScoreDefinition } from "./layout";
import type { Score } from "./score";
import { collectLayoutParts } from "./layoutPartIds";
import { houseInstrumentNameDisplay, scorePageSetupRole } from "./pageSetup";

export type InstrumentNameDisplayValue = InstrumentNameDisplayPolicy | "custom";

export function scoreLayoutIds(score: ScoreDefinition): string[] {
  return [
    ...(score.layout ? [score.layout] : []),
    ...(score.pages ?? []).flatMap((page) => [
      ...(page.layout ? [page.layout] : []),
      ...page.systems.flatMap((system) => (system.layout ? [system.layout] : [])),
    ]),
  ];
}

function collectStaffs(content: readonly LayoutContent[], result: LayoutStaff[]): void {
  for (const node of content) {
    if (node.type === "staff") result.push(node);
    else collectStaffs(node.content, result);
  }
}

function hasLiteralLabel(content: readonly LayoutContent[]): boolean {
  return content.some((node) => {
    if (node.type === "group") {
      const instrumentLabel = collectLayoutParts(node.content).size <= 1;
      return (
        (instrumentLabel && (node.label !== undefined || node.labelRef !== undefined)) || hasLiteralLabel(node.content)
      );
    }
    return node.label !== undefined || node.sources.some((source) => source.label !== undefined);
  });
}

/** A label target names the part itself or a performer that plays it. */
function targetsPart(target: string | undefined, part: string | undefined, document: Score): boolean {
  if (target === undefined || target === part) return true;
  return (
    part !== undefined &&
    (document.performers ?? []).some((performer) => performer.id === target && performer.parts.includes(part))
  );
}

function uniformLayoutPolicy(
  content: readonly LayoutContent[],
  document: Score,
): {
  firstSystem: InstrumentNameDisplayValue;
  subsequentSystems: InstrumentNameDisplayValue;
} {
  const staffs: LayoutStaff[] = [];
  collectStaffs(content, staffs);
  if (staffs.length === 0 || hasLiteralLabel(content)) return { firstSystem: "custom", subsequentSystems: "custom" };
  const refs = staffs.flatMap((staff) =>
    [staff.labelRef, ...staff.sources.map((source) => source.labelRef)].filter((ref) => ref !== undefined),
  );
  if (refs.length === 0) return { firstSystem: "hidden", subsequentSystems: "hidden" };
  if (
    staffs.some((staff) => {
      const refs = [staff.labelRef, ...staff.sources.map((source) => source.labelRef)].filter(
        (ref) => ref !== undefined,
      );
      return (
        refs.length !== 1 ||
        !targetsPart(staff.labelRef?.target, staff.sources[0]?.part, document) ||
        staff.sources.some((source) => !targetsPart(source.labelRef?.target, source.part, document))
      );
    })
  ) {
    return { firstSystem: "custom", subsequentSystems: "custom" };
  }
  if (refs.every((ref) => (ref.ref ?? "auto") === "auto")) {
    return { firstSystem: "full", subsequentSystems: "short" };
  }
  if (refs.every((ref) => ref.ref === "name")) return { firstSystem: "full", subsequentSystems: "full" };
  if (refs.every((ref) => ref.ref === "shortName")) return { firstSystem: "short", subsequentSystems: "short" };
  return { firstSystem: "custom", subsequentSystems: "custom" };
}

export type InstrumentNameDisplaySource = "override" | "house" | "layout";

/** Saved MNX labels remain layout overrides until the user chooses the house style. */
export function effectiveInstrumentNameDisplay(
  document: Score,
  scoreIndex: number,
): {
  firstSystem: InstrumentNameDisplayValue;
  subsequentSystems: InstrumentNameDisplayValue;
  source: InstrumentNameDisplaySource;
} {
  const view = document.scores?.[scoreIndex];
  if (view?.instrumentNameDisplay) return { ...view.instrumentNameDisplay, source: "override" };
  const house = document.instrumentNameDisplayDefaults?.[scorePageSetupRole(document, scoreIndex)];
  if (house) return { ...house, source: "house" };
  const ids = new Set(view ? scoreLayoutIds(view) : []);
  const content = document.layouts?.filter((layout) => ids.has(layout.id)).flatMap((layout) => layout.content) ?? [];
  const defaults = houseInstrumentNameDisplay(document, scorePageSetupRole(document, scoreIndex));
  if (content.length === 0) return { ...defaults, source: "house" };
  const policy = uniformLayoutPolicy(content, document);
  const followsHouse =
    policy.firstSystem === defaults.firstSystem && policy.subsequentSystems === defaults.subsequentSystems;
  return { ...policy, source: followsHouse ? "house" : "layout" };
}
