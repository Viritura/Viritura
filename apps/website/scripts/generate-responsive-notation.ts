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
// A 7 mm staff, a common size for printed instrumental parts, on every screen.
const STAFF_SPACE_PX = (7 / 4) * PX_PER_MM;

const layouts = [];
for (const {
  diagonal,
  pixels: [pixelWidth, pixelHeight],
  ...preset
} of TABLETS) {
  // Physical screen size from the manufacturer's diagonal and pixel grid, in CSS pixels at actual size.
  const pxPerDevicePixel = (diagonal * 96) / Math.hypot(pixelWidth, pixelHeight);
  const width = Math.round(pixelWidth * pxPerDevicePixel);
  const height = Math.round(pixelHeight * pxPerDevicePixel);
  const { svg, systemStarts, lastMeasure } = await engraveReader(mnx, scoreIndex, width, height, STAFF_SPACE_PX);
  if (systemStarts[0] !== 0 || lastMeasure !== doc.global.measures.length - 1 || systemStarts.length < 4) {
    throw new Error(`Unexpected Beethoven horn part range for ${preset.model}`);
  }
  writeFileSync(resolve(outputPath, `${preset.id}.svg`), `${svg}\n`);
  layouts.push({
    ...preset,
    width,
    height,
    widthMm: Math.round(width / PX_PER_MM),
    heightMm: Math.round(height / PX_PER_MM),
    systemStarts: systemStarts.map((start) => start + 1),
  });
}
writeFileSync(
  resolve(websiteRoot, "src/responsiveNotation/readerLayouts.json"),
  `${JSON.stringify({ measureCount: doc.global.measures.length, layouts }, null, 2)}\n`,
);
