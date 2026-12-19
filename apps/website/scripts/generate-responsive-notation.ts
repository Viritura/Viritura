/** Run with `pnpm --filter @viritura/website generate:responsive-notation`. */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { readBeethovenHorn } from "./page-turn-explainer/beethovenHorn";
import { engravePrintPages, engraveReader } from "./page-turn-explainer/engravePart";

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
    id: "ipad-pro",
    model: "Apple iPad Pro",
    sizeLabel: "13-inch display",
    diagonal: 13,
    pixels: [2064, 2752] as const,
    specs: "https://www.apple.com/ipad-pro/specs/",
  },
];

const websiteRoot = resolve(import.meta.dirname, "..");
const { mnx, scoreIndex, doc } = readBeethovenHorn(websiteRoot);
const outputPath = resolve(websiteRoot, "public/responsive-notation");
mkdirSync(outputPath, { recursive: true });

const PX_PER_MM = 96 / 25.4;
// The Bärenreiter Urtext horn part (BA 9005-65) is printed on 25.5 x 32.5 cm paper
// with a staff of about 7.4 mm and 16 mm margins, measured from the IMSLP scan.
const PRINT_STAFF_MM = 7.4;
const PART_PAGE_MM = { width: 255, height: 325, margin: 16 };
// Musicians most often read parts on a 13-inch iPad Pro, where a scaled page is
// closest to print. Reflow keeps that reading size on every screen.
const REFERENCE_TABLET = "ipad-pro";

const screens = TABLETS.map(({ diagonal, pixels: [pixelWidth, pixelHeight], ...preset }) => {
  // Physical screen size from the manufacturer's diagonal and pixel grid, in CSS pixels at actual size.
  const pxPerDevicePixel = (diagonal * 96) / Math.hypot(pixelWidth, pixelHeight);
  const width = Math.round(pixelWidth * pxPerDevicePixel);
  const height = Math.round(pixelHeight * pxPerDevicePixel);
  // A PDF reader fits the whole page on screen.
  const fitPage = Math.min(width / PX_PER_MM / PART_PAGE_MM.width, height / PX_PER_MM / PART_PAGE_MM.height);
  return { ...preset, width, height, pdfStaffMm: PRINT_STAFF_MM * fitPage };
});
const staffMm = screens.find(({ id }) => id === REFERENCE_TABLET)!.pdfStaffMm;
const spatium = (staffMm / 4) * PX_PER_MM;

const printPages = await engravePrintPages(
  mnx,
  scoreIndex,
  {
    width: PART_PAGE_MM.width * PX_PER_MM,
    height: PART_PAGE_MM.height * PX_PER_MM,
    margin: PART_PAGE_MM.margin * PX_PER_MM,
  },
  (PRINT_STAFF_MM / 4) * PX_PER_MM,
);
printPages.forEach((svg, index) => writeFileSync(resolve(outputPath, `print-${index + 1}.svg`), `${svg}\n`));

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
      print: {
        pageCount: printPages.length,
        aspect: PART_PAGE_MM.width / PART_PAGE_MM.height,
        staffMm: PRINT_STAFF_MM,
        widthCm: PART_PAGE_MM.width / 10,
        heightCm: PART_PAGE_MM.height / 10,
      },
      layouts,
    },
    null,
    2,
  )}\n`,
);
