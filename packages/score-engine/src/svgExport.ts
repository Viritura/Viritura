import {
  readAssetBytes,
  wasmExportSvg,
  wasmExportSvgExcerpt,
  type DisplayList as RendererDisplayList,
} from "@viritura/renderer";
import { pageLayoutsOf } from "./displayListHandle";
import { layoutFailure, mnxJson } from "./layoutRequest";
import { displayListWithInk } from "./paint";
import type { SvgExcerpt, SvgExcerptOptions, SvgOptions } from "./types";

/** Display-list units are CSS pixels: 96 per inch. */
const MM_PER_UNIT = 25.4 / 96;

const fontBytes = new Map<string, Promise<Uint8Array>>();

function loadFontBytes(url: string): Promise<Uint8Array> {
  let bytes = fontBytes.get(url);
  if (!bytes) {
    bytes = readAssetBytes(url).then((data) => new Uint8Array(data));
    // Let a failed fetch be retried.
    bytes.catch(() => fontBytes.delete(url));
    fontBytes.set(url, bytes);
  }
  return bytes;
}

function outlineFonts(assetBase: string): Promise<[Uint8Array, Uint8Array]> {
  return Promise.all([
    loadFontBytes(`${assetBase}fonts/Bravura.otf`),
    loadFontBytes(`${assetBase}fonts/LibertinusSerif-Regular.otf`),
  ]);
}

export async function exportSvgExcerpt(
  mnx: string | object,
  assetBase: string,
  opts: SvgExcerptOptions,
): Promise<SvgExcerpt> {
  if (opts.padding !== undefined && (!Number.isFinite(opts.padding) || opts.padding < 0)) {
    throw new RangeError("SVG excerpt padding must be finite and non-negative");
  }
  const json = mnxJson(mnx);
  const [bravura, text] = await outlineFonts(assetBase);
  try {
    return wasmExportSvgExcerpt(json, bravura, text, JSON.stringify(opts));
  } catch (err) {
    throw layoutFailure(err);
  }
}

/**
 * Export one page as standalone SVG. Glyphs and text are converted to path
 * outlines, so the result needs no fonts.
 */
export async function exportPageSvg(
  displayList: RendererDisplayList,
  assetBase: string,
  opts: SvgOptions,
): Promise<string> {
  const pageIndex = opts.page ?? 0;
  const pages = pageLayoutsOf(displayList);
  const page = pages[pageIndex];
  if (!page) throw new RangeError(`Page ${pageIndex} out of range (0-${pages.length - 1})`);
  const [bravura, text] = await outlineFonts(assetBase);
  const source = displayListWithInk(displayList, opts.ink);
  const svgPages = wasmExportSvg(
    JSON.stringify(source),
    bravura,
    text,
    MM_PER_UNIT,
    1,
    displayList.width * MM_PER_UNIT,
    page.height * MM_PER_UNIT,
  );
  const svg = svgPages[pageIndex]?.svg;
  if (svg === undefined) throw new RangeError(`Page ${pageIndex} was not exported`);
  return svg;
}
