import { loadEngine, type Engine } from "@viritura/score-engine";
import { SCORE_ENGINE_ASSET_BASE_URL } from "../../scoreEngineAssets";
import { loadDocScoreSample } from "./docScoreSamples";

/** Narrowest layout width; narrower columns scale the image down instead of reflowing further. */
const MIN_LAYOUT_WIDTH = 440;
/** Widest layout width, so samples keep a readable staff size in wide columns. */
const MAX_LAYOUT_WIDTH = 760;
/**
 * Generous margins leave room for instrument names, lyrics, and markings that
 * the engine places outside the systems; the image is cropped to its ink afterwards.
 */
const LAYOUT_MARGINS = { top: 40, right: 24, bottom: 60, left: 48 } as const;
/** White space kept around the ink, in layout units. */
const INK_PADDING = 6;
const SVG_NS = "http://www.w3.org/2000/svg";

export interface ScoreSampleImage {
  readonly svg: string;
  readonly width: number;
  readonly height: number;
}

/**
 * Engrave a guide sample with the site's pinned engine as one naturally tall
 * page sized to the docs column, then export standalone SVG cropped to its ink.
 */
export async function renderScoreSample(
  src: string,
  score: string | undefined,
  availableWidth: number,
): Promise<ScoreSampleImage> {
  const [engine, mnx] = await Promise.all([
    loadEngine({ assetBaseUrl: SCORE_ENGINE_ASSET_BASE_URL }),
    loadDocScoreSample(src),
  ]);
  const contentWidth = Math.min(MAX_LAYOUT_WIDTH, Math.max(MIN_LAYOUT_WIDTH, Math.floor(availableWidth)));
  const pageWidth = contentWidth + LAYOUT_MARGINS.left + LAYOUT_MARGINS.right;
  const displayList = engine.layout(mnx, {
    pageWidth,
    scoreIndex: scoreIndexFor(engine, mnx, src, score),
    continuousVertical: true,
    pageSetup: { height: pageWidth * 4, margins: { ...LAYOUT_MARGINS } },
  });
  const page = engine.measure(displayList).pages[0];
  if (!page) throw new Error(`Score sample "${src}" produced no pages.`);
  return cropToInk(await engine.toSvg(displayList, { page: 0 }), page.width);
}

function scoreIndexFor(engine: Engine, mnx: string, src: string, score: string | undefined): number {
  if (score === undefined) return 0;
  const entry = engine.info(mnx).scores.find((candidate) => candidate.name === score);
  if (!entry) throw new Error(`Score sample "${src}" has no score named "${score}".`);
  return entry.index;
}

/**
 * Measure the engraved ink in the live document and shrink the SVG's viewBox
 * to it, so the image carries no page margins or unused staff width.
 */
function cropToInk(svgSource: string, pageWidth: number): ScoreSampleImage {
  const root = new DOMParser().parseFromString(svgSource, "image/svg+xml").documentElement;
  if (!(root instanceof SVGSVGElement)) throw new Error("Score engine returned invalid SVG.");
  const [, , viewWidth = pageWidth] = (root.getAttribute("viewBox") ?? "").trim().split(/\s+/).map(Number);
  const unitsPerPixel = viewWidth / pageWidth;

  const ink = document.createElementNS(SVG_NS, "g");
  for (const child of [...root.children]) {
    if (!isPageBackground(child)) ink.append(child);
  }
  const probe = document.createElementNS(SVG_NS, "svg");
  probe.setAttribute("viewBox", root.getAttribute("viewBox") ?? "");
  probe.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;visibility:hidden";
  probe.append(ink);
  document.body.append(probe);
  const box = ink.getBBox();
  probe.remove();

  const padding = INK_PADDING * unitsPerPixel;
  const x = box.x - padding;
  const y = box.y - padding;
  const width = box.width + padding * 2;
  const height = box.height + padding * 2;
  root.replaceChildren(ink);
  root.setAttribute("viewBox", `${x} ${y} ${width} ${height}`);
  root.setAttribute("width", `${width / unitsPerPixel}`);
  root.setAttribute("height", `${height / unitsPerPixel}`);
  return {
    svg: new XMLSerializer().serializeToString(root),
    width: width / unitsPerPixel,
    height: height / unitsPerPixel,
  };
}

function isPageBackground(element: Element): boolean {
  return element.localName === "rect" && element.getAttribute("width") === "100%";
}
