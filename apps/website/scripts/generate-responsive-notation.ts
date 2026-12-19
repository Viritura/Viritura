/** Run with `pnpm --filter @viritura/website generate:responsive-notation`. */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { hornPartMnx, readBeethovenHorn } from "./page-turn-explainer/beethovenHorn";
import { READER_MARGIN_RATIO, engraveReader } from "./page-turn-explainer/engravePart";

const TABLETS = [
  {
    id: "galaxy-tab-s11",
    model: "Samsung Galaxy Tab S11",
    sizeLabel: "11-inch display",
    diagonal: 11,
    pixels: [1600, 2560] as const,
    bodyMm: [165.3, 253.8] as const,
    cornerMm: { screen: 4, body: 12 },
    specs: "https://www.samsungmobilepress.com/media-assets/galaxy-tab-s11-ultra?tab=specs",
  },
  {
    id: "surface-pro",
    model: "Microsoft Surface Pro",
    sizeLabel: "13-inch display",
    diagonal: 13,
    pixels: [1920, 2880] as const,
    bodyMm: [209, 287] as const,
    cornerMm: { screen: 3, body: 8 },
    specs: "https://www.microsoft.com/en-us/surface/devices/surface-pro",
  },
  {
    id: "ipad-pro",
    model: "Apple iPad Pro",
    sizeLabel: "13-inch display",
    diagonal: 13,
    pixels: [2064, 2752] as const,
    bodyMm: [215.5, 281.6] as const,
    cornerMm: { screen: 3.5, body: 12 },
    specs: "https://www.apple.com/ipad-pro/specs/",
  },
];

const websiteRoot = resolve(import.meta.dirname, "..");
const { mnx, scoreIndex, doc } = readBeethovenHorn(websiteRoot);
const outputPath = resolve(websiteRoot, "public/responsive-notation");
mkdirSync(outputPath, { recursive: true });
writeFileSync(resolve(outputPath, "horn-part.mnx"), hornPartMnx(websiteRoot));

const PX_PER_MM = 96 / 25.4;
// The printed comparison is the public-domain Breitkopf & Härtel horn part
// (plate Orch.-B. 10, Kalmus reprint), IMSLP #35621. Its 400 dpi scan has
// 3600 x 4800 px pages (9 x 12 in) with 101.5 px staves; movement 1 fills
// pages 1 and 2, exported to public/responsive-notation/print-*.png.
const PRINT = {
  source: "https://imslp.org/wiki/Special:ImagefromIndex/35621",
  pages: 2,
  widthMm: 228.6,
  heightMm: 304.8,
  staffMm: (101.5 / 400) * 25.4,
};
// The 13-inch iPad Pro shows a scaled page closest to print. Reflow keeps that reading size on every screen.
const REFERENCE_TABLET = "ipad-pro";

const screens = TABLETS.map(({ diagonal, pixels: [pixelWidth, pixelHeight], bodyMm, cornerMm, ...preset }) => {
  // Physical screen size from the manufacturer's diagonal and pixel grid, in CSS pixels at actual size.
  const pxPerDevicePixel = (diagonal * 96) / Math.hypot(pixelWidth, pixelHeight);
  const width = Math.round(pixelWidth * pxPerDevicePixel);
  const height = Math.round(pixelHeight * pxPerDevicePixel);
  // A PDF reader fits the whole page on screen.
  const fitPage = Math.min(width / PX_PER_MM / PRINT.widthMm, height / PX_PER_MM / PRINT.heightMm);
  // Unbranded frame drawn from the published body size; corner radii are approximate.
  const body = {
    width: Math.round(bodyMm[0] * PX_PER_MM),
    height: Math.round(bodyMm[1] * PX_PER_MM),
    radius: Math.round(cornerMm.body * PX_PER_MM),
    screenRadius: Math.round(cornerMm.screen * PX_PER_MM),
  };
  return { ...preset, width, height, body, pdfStaffMm: PRINT.staffMm * fitPage };
});
const staffMm = screens.find(({ id }) => id === REFERENCE_TABLET)!.pdfStaffMm;
const spatium = (staffMm / 4) * PX_PER_MM;

const layouts = [];
for (const { pdfStaffMm, ...screen } of screens) {
  const { width, height } = screen;
  const { svg, systemStarts, lastMeasure } = await engraveReader(mnx, scoreIndex, width, height, spatium);
  if (systemStarts[0] !== 0 || lastMeasure !== doc.global.measures.length - 1 || systemStarts.length < 4) {
    throw new Error(`Unexpected Beethoven horn part range for ${screen.model}`);
  }
  writeFileSync(resolve(outputPath, `${screen.id}.svg`), `${svg}\n`);
  layouts.push({
    ...screen,
    widthMm: Math.round(width / PX_PER_MM),
    heightMm: Math.round(height / PX_PER_MM),
    pdfStaffMm: Math.round(pdfStaffMm * 10) / 10,
    systemStarts: systemStarts.map((start) => start + 1),
  });
}
writeFileSync(
  resolve(websiteRoot, "src/responsiveNotation/readerLayouts.json"),
  `${JSON.stringify(
    {
      measureCount: doc.global.measures.length,
      staffMm: Math.round(staffMm * 10) / 10,
      marginRatio: READER_MARGIN_RATIO,
      print: {
        source: PRINT.source,
        pageCount: PRINT.pages,
        staffMm: Math.round(PRINT.staffMm * 10) / 10,
      },
      layouts,
    },
    null,
    2,
  )}\n`,
);
