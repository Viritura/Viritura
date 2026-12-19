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

const layouts = [];
for (const {
  diagonal,
  pixels: [pixelWidth, pixelHeight],
  ...preset
} of TABLETS) {
  // Use one simulated density to keep staff size fixed across physical screen sizes.
  const scale = (110 * diagonal) / Math.hypot(pixelWidth, pixelHeight);
  const width = Math.round(pixelWidth * scale);
  const height = Math.round(pixelHeight * scale);
  const { svg, systemStarts, lastMeasure } = await engraveReader(mnx, scoreIndex, width, height);
  if (systemStarts[0] !== 0 || lastMeasure !== doc.global.measures.length - 1 || systemStarts.length < 4) {
    throw new Error(`Unexpected Beethoven horn part range for ${preset.model}`);
  }
  writeFileSync(resolve(outputPath, `${preset.id}.svg`), `${svg}\n`);
  layouts.push({ ...preset, width, height, systemStarts: systemStarts.map((start) => start + 1) });
}
writeFileSync(
  resolve(websiteRoot, "src/responsiveNotation/readerLayouts.json"),
  `${JSON.stringify({ measureCount: doc.global.measures.length, layouts }, null, 2)}\n`,
);
