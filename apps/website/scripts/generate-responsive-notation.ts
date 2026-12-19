/** Run with `pnpm --filter @viritura/website generate:responsive-notation`. */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { hornPartMnx, readBeethovenHorn } from "./page-turn-explainer/beethovenHorn";
import { READER_MARGIN_RATIO, engraveReader } from "./page-turn-explainer/engravePart";

const TABLETS = [
  {
    id: "ipad-pro",
    model: "Apple iPad Pro",
    sizeLabel: "13-inch display",
    diagonal: 13,
    pixels: [2064, 2752] as const,
    bodyMm: [215.5, 281.6] as const,
    // Front: space black glass, aluminium band; camera and Face ID sensors on the landscape edge.
    frame: {
      finish: "space-black",
      rimMm: 0.7,
      screenCornerMm: 3.5,
      sensors: [
        { offsetMm: -7, diameterMm: 1.2, kind: "sensor" },
        { offsetMm: 0, diameterMm: 2.4, kind: "camera" },
        { offsetMm: 5, diameterMm: 1.2, kind: "sensor" },
        { offsetMm: 8, diameterMm: 1.6, kind: "sensor" },
      ],
    },
    specs: "https://www.apple.com/ipad-pro/specs/",
  },
  {
    id: "surface-pro",
    model: "Microsoft Surface Pro",
    sizeLabel: "13-inch display",
    diagonal: 13,
    pixels: [1920, 2880] as const,
    bodyMm: [209, 287] as const,
    // Front: wide landscape-top bezel carrying the camera, Windows Hello IR pair and light sensor.
    frame: {
      finish: "platinum",
      rimMm: 1.4,
      screenCornerMm: 2.5,
      bodyCornerMm: 7,
      sensors: [
        { offsetMm: -12, diameterMm: 1.4, kind: "sensor" },
        { offsetMm: -7, diameterMm: 2, kind: "sensor" },
        { offsetMm: 0, diameterMm: 2.6, kind: "camera" },
        { offsetMm: 7, diameterMm: 1.2, kind: "sensor" },
      ],
    },
    specs: "https://www.microsoft.com/en-us/surface/devices/surface-pro",
  },
  {
    id: "galaxy-tab-s12-ultra",
    model: "Samsung Galaxy Tab S12 Ultra",
    sizeLabel: "14.6-inch display",
    diagonal: 14.6,
    pixels: [1848, 2960] as const,
    bodyMm: [208.5, 326.3] as const,
    // Front: symmetric bezels and a droplet notch, measured from Samsung's product imagery against the 326.3 mm body:
    // about 12 mm across at the screen edge and 2.8 mm deep, with the camera in the bezel 1 mm outside the screen.
    frame: {
      finish: "graphite",
      rimMm: 0.9,
      screenCornerMm: 5,
      notch: { lengthMm: 12, depthMm: 2.8 },
      sensors: [{ offsetMm: 0, diameterMm: 2.2, kind: "camera", edgeMm: 1 }],
    },
    specs: "https://developer.samsung.com/galaxy-emulator-skin/galaxy-tab.html",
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

const screens = TABLETS.map(({ diagonal, pixels: [pixelWidth, pixelHeight], bodyMm, frame, ...preset }) => {
  // Physical screen size from the manufacturer's diagonal and pixel grid, in CSS pixels at actual size.
  const pxPerDevicePixel = (diagonal * 96) / Math.hypot(pixelWidth, pixelHeight);
  const width = Math.round(pixelWidth * pxPerDevicePixel);
  const height = Math.round(pixelHeight * pxPerDevicePixel);
  // A PDF reader fits the whole page on screen.
  const fitPage = Math.min(width / PX_PER_MM / PRINT.widthMm, height / PX_PER_MM / PRINT.heightMm);
  // Unbranded frame drawn from the published body size. Corners are concentric with the
  // screen unless a maker rounds the body differently; front geometry is approximate.
  const px = (mm: number) => Math.round(mm * PX_PER_MM * 10) / 10;
  const bodyWidth = Math.round(bodyMm[0] * PX_PER_MM);
  const bodyHeight = Math.round(bodyMm[1] * PX_PER_MM);
  const sideBezelMm = (bodyMm[0] - width / PX_PER_MM) / 2;
  const endBezelMm = (bodyMm[1] - height / PX_PER_MM) / 2;
  const body = {
    width: bodyWidth,
    height: bodyHeight,
    radius: px(frame.bodyCornerMm ?? frame.screenCornerMm + Math.min(sideBezelMm, endBezelMm)),
    screenRadius: px(frame.screenCornerMm),
    finish: frame.finish,
    rim: px(frame.rimMm),
    sensors: frame.sensors.map(({ offsetMm, diameterMm, kind, ...sensor }) => ({
      offset: px(offsetMm),
      size: px(diameterMm),
      kind,
      // Distance from the screen edge to the sensor centre; omitted sensors centre in the bezel.
      edge: "edgeMm" in sensor ? px(sensor.edgeMm) : null,
    })),
    notch: frame.notch && { length: px(frame.notch.lengthMm), depth: px(frame.notch.depthMm) },
  };
  return { ...preset, width, height, body, pdfStaffMm: PRINT.staffMm * fitPage };
});
// Default reflow staff: larger than the fitted page on every preset (the iPad Pro fits it at 5.6 mm),
// and close to the 6.4 mm printed staff.
const staffMm = 6;
const spatium = (staffMm / 4) * PX_PER_MM;

const layouts = [];
for (const { pdfStaffMm: _pdfStaffMm, ...screen } of screens) {
  const { width, height } = screen;
  const { svg, systemStarts, lastMeasure } = await engraveReader(mnx, scoreIndex, width, height, spatium);
  if (systemStarts[0] !== 0 || lastMeasure !== doc.global.measures.length - 1 || systemStarts.length < 4) {
    throw new Error(`Unexpected Beethoven horn part range for ${screen.model}`);
  }
  writeFileSync(resolve(outputPath, `${screen.id}.svg`), `${svg}\n`);
  layouts.push({
    ...screen,
    systemStarts: systemStarts.map((start) => start + 1),
  });
}
writeFileSync(
  resolve(websiteRoot, "src/responsiveNotation/readerLayouts.json"),
  `${JSON.stringify(
    {
      measureCount: doc.global.measures.length,
      staffMm,
      marginRatio: READER_MARGIN_RATIO,
      print: {
        source: PRINT.source,
        pageCount: PRINT.pages,
      },
      layouts,
    },
    null,
    2,
  )}\n`,
);
