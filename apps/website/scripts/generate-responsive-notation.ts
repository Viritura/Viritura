/** Run with `pnpm --filter @viritura/website generate:responsive-notation`. */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { readBeethovenHorn } from "./page-turn-explainer/beethovenHorn";
import { engraveReader } from "./page-turn-explainer/engravePart";

const TABLETS = [
  {
    id: "ipad-mini",
    model: "Apple iPad mini",
    sizeLabel: "8.3-inch display",
    diagonal: 8.3,
    pixels: [1488, 2266] as const,
    specs: "https://support.apple.com/en-us/121456",
  },
  {
    id: "ipad-air",
    model: "Apple iPad Air",
    sizeLabel: "11-inch display",
    diagonal: 10.86,
    pixels: [1640, 2360] as const,
    specs: "https://www.apple.com/ipad-air/specs/",
  },
  {
    id: "galaxy-tab",
    model: "Samsung Galaxy Tab S10 Ultra",
    sizeLabel: "14.6-inch display",
    diagonal: 14.6,
    pixels: [1848, 2960] as const,
    specs:
      "https://www.samsung.com/uk/business/tablets/galaxy-tab-s/galaxy-tab-s10-ultra-silver-512gb-5g-sm-x926bzspeub/",
  },
];

const websiteRoot = resolve(import.meta.dirname, "..");
const { mnx, scoreIndex, doc } = readBeethovenHorn(websiteRoot);
const outputPath = resolve(websiteRoot, "public/responsive-notation");
mkdirSync(outputPath, { recursive: true });

const PX_PER_MM = 96 / 25.4;
// The Bärenreiter Urtext horn part (BA 9005-65) is printed on 25.5 x 32.5 cm paper
// with a staff of about 7.4 mm, measured from the IMSLP scan. A tablet PDF reader
// scales that page to fit the screen, shrinking the staff.
const PRINT_STAFF_MM = 7.4;
const PART_PAGE_MM = { width: 255, height: 325 };

const screens = TABLETS.map(({ diagonal, pixels: [pixelWidth, pixelHeight], ...preset }) => {
  // Physical screen size from the manufacturer's diagonal and pixel grid, in CSS pixels at actual size.
  const pxPerDevicePixel = (diagonal * 96) / Math.hypot(pixelWidth, pixelHeight);
  const width = Math.round(pixelWidth * pxPerDevicePixel);
  const height = Math.round(pixelHeight * pxPerDevicePixel);
  const fitPage = Math.min(width / PX_PER_MM / PART_PAGE_MM.width, height / PX_PER_MM / PART_PAGE_MM.height);
  return { ...preset, width, height, pdfStaffMm: PRINT_STAFF_MM * fitPage };
});
// Scaling each PDF keeps the print line breaks. Reflow instead keeps one tablet
// reading size everywhere: the middle device's fit-to-screen staff.
const staffMm = screens.map(({ pdfStaffMm }) => pdfStaffMm).sort((a, b) => a - b)[Math.floor(screens.length / 2)]!;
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
  `${JSON.stringify({ measureCount: doc.global.measures.length, staffMm: Math.round(staffMm * 10) / 10, layouts }, null, 2)}\n`,
);
