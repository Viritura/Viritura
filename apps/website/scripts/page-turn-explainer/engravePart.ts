/** Engrave one MNX part with the published engine and read back its page plan. */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { optimize } from "svgo";

interface WasmEngine {
  initSync(input: { module: Uint8Array }): unknown;
  set_emit_layout_debug(enabled: boolean): void;
  compute_mnx_score_layout(
    mnx: string,
    spatium: number,
    pageWidth: number,
    scoreIndex: number,
    pageSetupJson: string,
  ): string;
  export_svg(
    displayList: string,
    bravura: Uint8Array,
    textFont: Uint8Array,
    spatiumMm: number,
    spPixels: number,
    pageWidthMm: number,
    pageHeightMm: number,
  ): string;
}

interface MeasureBound {
  index: number;
  system_index: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface DebugSystem {
  systemIndex: number;
  lastMeasure: number;
  boundary?: { tailSeconds: number; headSeconds: number };
}

interface DisplayList {
  height: number;
  pages: { systemIndices: number[]; yOffset: number }[];
  measure_bounds: MeasureBound[];
  layout_debug: {
    pagination: { pages: { kind: string; physicalTurnAfter: boolean }[]; systems: DebugSystem[] };
  };
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Turn {
  /** Index of the page the player turns away from. */
  readonly afterPage: number;
  /** Zero-based global index of the page's last measure. */
  readonly lastMeasure: number;
  readonly seconds: number;
}

export interface EngravedPart {
  /** Page content in the export's millimetre viewBox, without the white paper. */
  readonly pages: string[];
  readonly turns: Turn[];
  /** Page-relative pixel boxes covering measures `first..=last`, one per system. */
  boxes(first: number, last: number): { page: number; box: Box }[];
}

export interface LayoutVariant {
  readonly planTurns: boolean;
  /** Stretch every page to the bottom margin, as other tools do after a manual page break. */
  readonly justifyEveryPage?: boolean;
}

/** Letter paper in CSS pixels. */
export const PAGE_WIDTH = 816;
export const PAGE_HEIGHT = 1056;
const MM_PER_PX = 25.4 / 96;
export const PAGE_VIEWBOX = `0 0 ${+(PAGE_WIDTH * MM_PER_PX).toFixed(1)} ${+(PAGE_HEIGHT * MM_PER_PX).toFixed(1)}`;
const SPATIUM = 9;
const MARGIN = 48;

const websiteRoot = resolve(import.meta.dirname, "../..");
const engineDist = resolve(
  dirname(createRequire(resolve(websiteRoot, "package.json")).resolve("@viritura/score-engine/package.json")),
  "dist",
);

let engine: WasmEngine | undefined;

async function loadEngine(): Promise<WasmEngine> {
  if (engine) return engine;
  const wasm = (await import(pathToFileURL(resolve(engineDist, "wasm/viritura_wasm.js")).href)) as WasmEngine;
  wasm.initSync({ module: readFileSync(resolve(engineDist, "wasm/viritura_wasm_bg.wasm")) });
  wasm.set_emit_layout_debug(true);
  engine = wasm;
  return wasm;
}

function pageSetup(variant: LayoutVariant): string {
  return JSON.stringify({
    page_height: PAGE_HEIGHT / SPATIUM,
    page_margin_top: MARGIN / SPATIUM,
    page_margin_right: MARGIN / SPATIUM,
    page_margin_bottom: MARGIN / SPATIUM,
    page_margin_left: MARGIN / SPATIUM,
    page_turns: { enabled: variant.planTurns, preset: "relaxed" },
    ...(variant.justifyEveryPage && { vertical_justify_threshold: 0 }),
  });
}

/** Drop the root element and white paper so the page can become a symbol. */
function pageContent(svg: string): string {
  const { data } = optimize(svg, { floatPrecision: 1, multipass: true });
  return data
    .replace(/^<svg[^>]*>/, "")
    .replace(/<\/svg>$/, "")
    .replace('<rect width="100%" height="100%" fill="#fff"/>', "");
}

function unionBox(box: Box | undefined, bound: MeasureBound): Box {
  if (!box) return { x: bound.x, y: bound.y, width: bound.width, height: bound.height };
  const x = Math.min(box.x, bound.x);
  const y = Math.min(box.y, bound.y);
  return {
    x,
    y,
    width: Math.max(box.x + box.width, bound.x + bound.width) - x,
    height: Math.max(box.y + box.height, bound.y + bound.height) - y,
  };
}

function exportPages(wasm: WasmEngine, json: string, width: number, height: number): { svg: string }[] {
  const fonts = resolve(engineDist, "fonts");
  return JSON.parse(
    wasm.export_svg(
      json,
      readFileSync(resolve(fonts, "Bravura.otf")),
      readFileSync(resolve(fonts, "LibertinusSerif-Regular.otf")),
      MM_PER_PX,
      1,
      width * MM_PER_PX,
      height * MM_PER_PX,
    ),
  ) as { svg: string }[];
}

/** Lay out the printed part on real paper. All lengths are CSS pixels (96 per inch). */
export async function engravePrintPages(
  mnx: string,
  scoreIndex: number,
  page: { width: number; height: number; margin: number },
  spatium: number,
) {
  const wasm = await loadEngine();
  const margin = page.margin / spatium;
  const setup = JSON.stringify({
    page_height: page.height / spatium,
    page_margin_top: margin,
    page_margin_right: margin,
    page_margin_bottom: margin,
    page_margin_left: margin,
  });
  const json = wasm.compute_mnx_score_layout(mnx, spatium, page.width, scoreIndex, setup);
  return exportPages(wasm, json, page.width, page.height).map(
    ({ svg }) => optimize(svg, { floatPrecision: 1, multipass: true }).data,
  );
}

/** Lay out one continuous reader view. All lengths are CSS pixels (96 per inch). */
export async function engraveReader(mnx: string, scoreIndex: number, width: number, height: number, spatium: number) {
  const wasm = await loadEngine();
  const margin = (width * (15 / 210)) / spatium;
  const setup = JSON.stringify({
    continuous_vertical: true,
    page_height: height / spatium,
    page_margin_top: margin,
    page_margin_right: margin,
    page_margin_bottom: margin,
    page_margin_left: margin,
  });
  const json = wasm.compute_mnx_score_layout(mnx, spatium, width, scoreIndex, setup);
  const list = JSON.parse(json) as DisplayList;
  const [page, ...rest] = exportPages(wasm, json, width, list.height);
  if (!page || rest.length > 0) throw new Error("Expected one continuous reader page");

  const startsBySystem = new Map<number, number>();
  let lastMeasure = -1;
  for (const { index, system_index: system } of list.measure_bounds) {
    startsBySystem.set(system, Math.min(startsBySystem.get(system) ?? index, index));
    lastMeasure = Math.max(lastMeasure, index);
  }
  const systemStarts = [...startsBySystem.values()].sort((a, b) => a - b);
  return { svg: optimize(page.svg, { floatPrecision: 1, multipass: true }).data, systemStarts, lastMeasure };
}

export async function engravePart(mnx: string, scoreIndex: number, variant: LayoutVariant): Promise<EngravedPart> {
  const wasm = await loadEngine();
  const json = wasm.compute_mnx_score_layout(mnx, SPATIUM, PAGE_WIDTH, scoreIndex, pageSetup(variant));
  const list = JSON.parse(json) as DisplayList;
  const exported = exportPages(wasm, json, PAGE_WIDTH, PAGE_HEIGHT);
  const debug = list.layout_debug.pagination;
  const systems = new Map(debug.systems.map((system) => [system.systemIndex, system]));
  const pageOfSystem = new Map(
    list.pages.flatMap((page, index) => page.systemIndices.map((system) => [system, index] as const)),
  );

  // A turn's window is the rest that ends the page plus the rest that opens the next.
  const turns = debug.pages.flatMap((page, afterPage): Turn[] => {
    const last = list.pages[afterPage]?.systemIndices.at(-1);
    const system = last === undefined ? undefined : systems.get(last);
    if (!page.physicalTurnAfter || !system?.boundary) return [];
    const { tailSeconds, headSeconds } = system.boundary;
    return [{ afterPage, lastMeasure: system.lastMeasure, seconds: tailSeconds + headSeconds }];
  });

  return {
    pages: exported.map(({ svg }) => pageContent(svg)),
    turns,
    boxes(first, last) {
      const bySystem = new Map<number, Box>();
      for (const bound of list.measure_bounds) {
        if (bound.index >= first && bound.index <= last) {
          bySystem.set(bound.system_index, unionBox(bySystem.get(bound.system_index), bound));
        }
      }
      return [...bySystem].map(([system, box]) => {
        const page = pageOfSystem.get(system) ?? 0;
        return { page, box: { ...box, y: box.y - (list.pages[page]?.yOffset ?? 0) } };
      });
    },
  };
}
