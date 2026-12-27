/**
 * Maps Denigma's `page-format` and `system-format` gaps onto Viritura page setup.
 *
 * Denigma states these lengths as drawn, with every page and system reduction
 * already applied, so they need only a unit conversion. Viritura keeps one page
 * size, margin set and staff size per score view, so a view takes the values
 * most of its pages and systems share, and the rest are reported.
 */

import {
  collectLayoutParts,
  pageSetupRoleForScore,
  type LayoutContent,
  type LayoutDefinition,
  type PageSetup,
  type PageSetupOverride,
  type PageSetupRole,
  type ScoreDefinition,
} from "@viritura/core";
import type { DenigmaDiagnostic } from "../types";
import { isAdaptedDenigmaGap, type NormalizedGap } from "./normalizeReport";
import { ensureRecordProperty, ensureViritura } from "./targetIndex";
import { isRecord, type GapApplication, type JsonRecord } from "./types";

export const MM_PER_EVPU = 25.4 / 288;

/** Fixed first-system indent the engine gives a paged view of a single part, in staff spaces. */
const SINGLE_PART_INDENT_SP = 4;
/** Differences below this are invisible in print. */
const TOLERANCE_MM = 0.1;

type Margins = PageSetup["margins"];

interface PageFormat {
  width: number;
  height: number;
  margins: Margins;
  scaling: number;
}

interface SystemFormat {
  margins?: { left: number; right: number };
  spatiumMm: number;
}

/** What placing page text needs to know about its Finale page and the view it was imported into. */
export interface PageTextGeometry {
  /** Finale's page reduction, which applies to page-text lengths and non-absolute font sizes. */
  pageScaling: number;
  /** Margins of the Finale page itself, in mm. */
  pageMargins: Margins;
  /** Margins stored on the view, in mm; page frames are measured from these. */
  storedMargins: Margins;
  spatiumMm: number;
}

export interface PageFormatAdaptation {
  applications: Map<number, GapApplication>;
  diagnostics: DenigmaDiagnostic[];
  /** Keyed by MNX page ID. */
  geometry: Map<string, PageTextGeometry>;
}

/** Page and system format gaps are summarized per score view rather than warned about one by one. */
export function isPageFormatGap(gap: NormalizedGap): boolean {
  return gap.type === "page-format" || gap.type === "system-format";
}

/** 0.0001 mm (or staff space) keeps files readable and is far below print resolution. */
export function roundLength(value: number): number {
  return Math.round(value * 10_000) / 10_000 || 0;
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function positive(value: unknown): value is number {
  return finite(value) && value > 0;
}

function toMm(evpu: number): number {
  return roundLength(evpu * MM_PER_EVPU);
}

function readPageFormat(gap: JsonRecord): PageFormat | undefined {
  const format = gap["pageFormat"];
  if (!isRecord(format) || format["unit"] !== "evpu" || !isRecord(format["margins"])) return undefined;
  const { width, height, scaling } = format;
  const { top, right, bottom, left } = format["margins"];
  if (!positive(width) || !positive(height) || !positive(scaling)) return undefined;
  if (!finite(top) || !finite(right) || !finite(bottom) || !finite(left)) return undefined;
  return {
    width: toMm(width),
    height: toMm(height),
    margins: { top: toMm(top), right: toMm(right), bottom: toMm(bottom), left: toMm(left) },
    scaling,
  };
}

function readSystemFormat(gap: JsonRecord): SystemFormat | undefined {
  const format = gap["systemFormat"];
  if (!isRecord(format) || format["unit"] !== "evpu" || !positive(format["staffSpace"])) return undefined;
  const margins = format["margins"];
  const result: SystemFormat = { spatiumMm: toMm(format["staffSpace"]) };
  if (isRecord(margins) && finite(margins["left"]) && finite(margins["right"])) {
    result.margins = { left: toMm(margins["left"]), right: toMm(margins["right"]) };
  }
  return result;
}

/** The value occurring most often; the earliest wins a tie. */
function mostCommon<T>(values: readonly T[]): T | undefined {
  const counts = new Map<string, { value: T; count: number }>();
  for (const value of values) {
    const key = JSON.stringify(value);
    const entry = counts.get(key);
    if (entry) entry.count++;
    else counts.set(key, { value, count: 1 });
  }
  let best: { value: T; count: number } | undefined;
  for (const entry of counts.values()) if (!best || entry.count > best.count) best = entry;
  return best?.value;
}

function pageShape({ width, height, margins }: PageFormat): Omit<PageFormat, "scaling"> {
  return { width, height, margins };
}

function hasName(value: JsonRecord): boolean {
  return (typeof value["label"] === "string" && value["label"].trim() !== "") || isRecord(value["labelRef"]);
}

function showsNames(content: unknown): boolean {
  return (
    Array.isArray(content) &&
    content.some(
      (node) =>
        isRecord(node) &&
        (hasName(node) ||
          (Array.isArray(node["sources"]) && node["sources"].some((source) => isRecord(source) && hasName(source))) ||
          showsNames(node["content"])),
    )
  );
}

function records(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

interface ViewPage {
  id: string;
  gapIndex: number;
  format: PageFormat;
  blank: boolean;
}

interface ViewSystem {
  gapIndex: number;
  format: SystemFormat;
}

interface View {
  pages: ViewPage[];
  systems: ViewSystem[];
  /** The engine sizes the name gutter from every system, so one named system reserves it on all of them. */
  showsNames: boolean;
  /** The engine indents the first system when it draws a single part. */
  indentsFirstSystem: boolean;
}

function readView(score: JsonRecord, layouts: ReadonlyMap<unknown, JsonRecord>, formats: FormatGaps): View {
  const view: View = { pages: [], systems: [], showsNames: false, indentsFirstSystem: false };
  let isFirstSystem = true;
  for (const page of records(score["pages"])) {
    const systems = records(page["systems"]);
    const pageGap = formats.pages.get(page["id"]);
    if (pageGap) view.pages.push({ id: String(page["id"]), blank: systems.length === 0, ...pageGap });
    for (const system of systems) {
      const content = layouts.get(system["layout"] ?? page["layout"] ?? score["layout"])?.["content"];
      view.showsNames ||= showsNames(content);
      if (isFirstSystem && Array.isArray(content)) {
        view.indentsFirstSystem = collectLayoutParts(content as LayoutContent[]).size === 1;
      }
      isFirstSystem = false;
      const systemGap = formats.systems.get(system["id"]);
      if (systemGap) view.systems.push(systemGap);
    }
  }
  return view;
}

interface FormatGaps {
  pages: Map<unknown, { gapIndex: number; format: PageFormat }>;
  systems: Map<unknown, ViewSystem>;
}

function collectFormatGaps(gaps: readonly NormalizedGap[], applications: Map<number, GapApplication>): FormatGaps {
  const formats: FormatGaps = { pages: new Map(), systems: new Map() };
  gaps.forEach((gap, gapIndex) => {
    if (!isPageFormatGap(gap) || !isAdaptedDenigmaGap(gap)) return;
    // Replaced once the gap is matched to a page or system of a score view.
    applications.set(gapIndex, {
      outcome: { disposition: "unhandled", reason: "The format is malformed or its page or system is unavailable." },
    });
    if (gap.type === "page-format") {
      const format = readPageFormat(gap);
      if (format) formats.pages.set(gap.anchor, { gapIndex, format });
    } else {
      const format = readSystemFormat(gap);
      if (format) formats.systems.set(gap.anchor, { gapIndex, format });
    }
  });
  return formats;
}

interface ViewSetup {
  setup: PageSetupOverride & { margins: Margins };
  pageFormat: Omit<PageFormat, "scaling">;
  /** System margins added to the page margins. */
  folded: { left: number; right: number };
  clamped: boolean;
}

/**
 * Finale measures system margins to the left staff edge, letting brackets hang
 * outside it, and so does Viritura. A margin the systems share can therefore
 * join the page margin exactly, except on the left of a view that shows names:
 * the engine already reserves a gutter there and would add the two together.
 */
function viewSetup(view: View): ViewSetup | undefined {
  const musicPages = view.pages.filter((page) => !page.blank);
  const pageFormat = mostCommon(
    (musicPages.length > 0 ? musicPages : view.pages).map((page) => pageShape(page.format)),
  );
  if (!pageFormat) return undefined;
  const right = mostCommon(view.systems.flatMap(({ format }) => (format.margins ? [format.margins.right] : []))) ?? 0;
  const laterLefts = view.systems.slice(1).flatMap(({ format }) => (format.margins ? [format.margins.left] : []));
  const left = view.showsNames ? 0 : (mostCommon(laterLefts) ?? 0);
  const { top, bottom } = pageFormat.margins;
  const exact = { top, right: pageFormat.margins.right + right, bottom, left: pageFormat.margins.left + left };
  const spatiumMm = mostCommon(view.systems.map(({ format }) => format.spatiumMm));
  return {
    setup: {
      width: pageFormat.width,
      height: pageFormat.height,
      orientation: pageFormat.width > pageFormat.height ? "landscape" : "portrait",
      margins: {
        top: roundLength(Math.max(0, exact.top)),
        right: roundLength(Math.max(0, exact.right)),
        bottom: roundLength(Math.max(0, exact.bottom)),
        left: roundLength(Math.max(0, exact.left)),
      },
      ...(spatiumMm === undefined ? {} : { spatiumMm }),
    },
    pageFormat,
    folded: { left, right },
    clamped: Object.values(exact).some((margin) => margin < 0),
  };
}

function application(reasons: readonly string[]): GapApplication {
  return reasons.length > 0
    ? { outcome: { disposition: "handled-partially", reason: reasons.join(" ") } }
    : { outcome: { disposition: "handled" } };
}

function systemReasons(view: View, { setup, folded }: ViewSetup, format: SystemFormat, isFirst: boolean): string[] {
  const reasons: string[] = [];
  if (format.spatiumMm !== setup.spatiumMm) {
    reasons.push("Systems with a different staff size use the size most systems share.");
  }
  if (!format.margins) return [...reasons, "Some system margins are unavailable."];
  if (Math.abs(format.margins.right - folded.right) > TOLERANCE_MM) {
    reasons.push("Systems with a different right margin use the margin most systems share.");
  }
  if (view.showsNames) {
    reasons.push("Left system margins are replaced by the space Viritura reserves for instrument names.");
  } else if (isFirst) {
    const indent = view.indentsFirstSystem ? SINGLE_PART_INDENT_SP * (setup.spatiumMm ?? 0) : 0;
    if (Math.abs(format.margins.left - folded.left - indent) > TOLERANCE_MM) {
      reasons.push("The first system's indent is replaced by Viritura's own.");
    }
  } else if (Math.abs(format.margins.left - folded.left) > TOLERANCE_MM) {
    reasons.push("Systems with a different left margin use the margin most systems share.");
  }
  return reasons;
}

/** Record one outcome per gap and return the distinct reasons for the view's single warning. */
function reportView(view: View, imported: ViewSetup, applications: Map<number, GapApplication>): string[] {
  const all = new Set<string>();
  const record = (gapIndex: number, reasons: string[]): void => {
    applications.set(gapIndex, application(reasons));
    reasons.forEach((reason) => all.add(reason));
  };
  const shape = JSON.stringify(imported.pageFormat);
  for (const page of view.pages) {
    const reasons: string[] = [];
    if (JSON.stringify(pageShape(page.format)) !== shape) {
      reasons.push("Pages with a different size or margins use the format most pages share.");
    }
    if (imported.clamped) reasons.push("Negative margins are not supported and became zero.");
    record(page.gapIndex, reasons);
  }
  view.systems.forEach((system, index) =>
    record(system.gapIndex, systemReasons(view, imported, system.format, index === 0)),
  );
  return [...all];
}

/** Only the fields a view does not inherit from its role's profile. */
function overridesOf(setup: ViewSetup["setup"], profile: ViewSetup["setup"]): PageSetupOverride | undefined {
  const result: PageSetupOverride = {};
  if (setup.width !== profile.width) result.width = setup.width;
  if (setup.height !== profile.height) result.height = setup.height;
  if (setup.orientation !== profile.orientation) result.orientation = setup.orientation;
  if (setup.spatiumMm !== undefined && setup.spatiumMm !== profile.spatiumMm) result.spatiumMm = setup.spatiumMm;
  const margins: Partial<Margins> = {};
  for (const side of ["top", "right", "bottom", "left"] as const) {
    if (setup.margins[side] !== profile.margins[side]) margins[side] = setup.margins[side];
  }
  if (Object.keys(margins).length > 0) result.margins = margins;
  return Object.keys(result).length > 0 ? result : undefined;
}

interface ImportedView {
  score: JsonRecord;
  role: PageSetupRole;
  setup: ViewSetup["setup"];
}

/**
 * Store the full score's format and the parts' most common format as the
 * document's default profiles, so House Style edits reach every imported view,
 * and override only what differs.
 */
function storePageSetups(document: JsonRecord, views: readonly ImportedView[]): void {
  const profiles = {
    score: views.find((view) => view.role === "score")?.setup,
    part: mostCommon(views.filter((view) => view.role === "part").map((view) => view.setup)),
  };
  if (views.length === 0) return;
  const defaults = ensureRecordProperty(ensureViritura(document), "pageSetupDefaults");
  for (const role of ["score", "part"] as const) {
    if (profiles[role]) defaults[role] = profiles[role];
  }
  for (const { score, role, setup } of views) {
    const profile = profiles[role];
    const overrides = profile && overridesOf(setup, profile);
    if (overrides) ensureViritura(score)["pageSetup"] = overrides;
  }
}

export function applyPageFormatGaps(gaps: readonly NormalizedGap[], document: JsonRecord): PageFormatAdaptation {
  const adaptation: PageFormatAdaptation = { applications: new Map(), diagnostics: [], geometry: new Map() };
  const formats = collectFormatGaps(gaps, adaptation.applications);
  const layouts = new Map(records(document["layouts"]).map((layout) => [layout["id"], layout]));
  const scores = records(document["scores"]);
  const partCount = records(document["parts"]).length;
  const imported: ImportedView[] = [];

  scores.forEach((score, scoreIndex) => {
    const view = readView(score, layouts, formats);
    const setup = viewSetup(view);
    if (!setup) return;
    const role = pageSetupRoleForScore(
      scores as unknown as ScoreDefinition[],
      scoreIndex,
      [...layouts.values()] as unknown as LayoutDefinition[],
      partCount,
    );
    imported.push({ score, role, setup: setup.setup });

    const { spatiumMm, margins: storedMargins } = setup.setup;
    if (spatiumMm !== undefined) {
      for (const { id, format } of view.pages) {
        adaptation.geometry.set(id, {
          pageScaling: format.scaling,
          pageMargins: format.margins,
          storedMargins,
          spatiumMm,
        });
      }
    }

    const reasons = reportView(view, setup, adaptation.applications);
    if (reasons.length > 0) {
      const name = typeof score["name"] === "string" && score["name"] ? score["name"] : `Score ${scoreIndex + 1}`;
      adaptation.diagnostics.push({
        severity: "warning",
        message: `Page layout of "${name}" was imported approximately: ${reasons.join(" ")}`,
      });
    }
  });

  storePageSetups(document, imported);
  return adaptation;
}
