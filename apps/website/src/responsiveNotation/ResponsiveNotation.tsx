import { useState, type CSSProperties } from "react";
import readerLayouts from "./readerLayouts.json";
import { useLiveReflow } from "./useLiveReflow";
import { useSharedScreenScale } from "./useSharedScreenScale";
import { WipeDivider } from "./WipeDivider";

const LARGEST = {
  width: Math.max(...readerLayouts.layouts.map(({ body }) => body.width)),
  height: Math.max(...readerLayouts.layouts.map(({ body }) => body.height)),
};
const PRINT_PAGES = Array.from({ length: readerLayouts.print.pageCount }, (_, index) => index + 1);
const PART = "Beethoven, Symphony No. 5, first movement, Horn in E-flat 1";
const STAFF_RANGE = { min: 4, max: 8, step: 0.2 };

export function ResponsiveNotation() {
  const [layout, setLayout] = useState(readerLayouts.layouts[0]!);
  const [split, setSplit] = useState(50);
  const [staffMm, setStaffMm] = useState(readerLayouts.staffMm);
  const { stageRef, scale } = useSharedScreenScale(LARGEST);
  const live = useLiveReflow(layout, staffMm, readerLayouts.staffMm);
  const scoreUrl = live.reflow?.src ?? `/responsive-notation/${layout.id}.svg`;
  const systemStarts = live.reflow?.systemStarts ?? layout.systemStarts;
  const [first, second, third] = systemStarts.slice(1, 4).map((measure) => measure - 1);
  // Whole CSS pixels keep the wipe edge and divider line on the same pixel column.
  const screenWidth = Math.round(layout.width * scale);
  const screenHeight = Math.round(layout.height * scale);
  const splitPx = Math.round((split / 100) * screenWidth);
  const bodyWidth = Math.round(layout.body.width * scale);
  const bodyHeight = Math.round(layout.body.height * scale);
  const bezelLeft = Math.round((bodyWidth - screenWidth) / 2);
  const bezelTop = Math.round((bodyHeight - screenHeight) / 2);
  const percent = Math.round(scale * 100);
  const { print } = readerLayouts;

  return (
    <section className="responsive-notation" id="responsive-notation" aria-labelledby="responsive-notation-title">
      <header className="section-heading">
        <h2 id="responsive-notation-title">Same part. Different screen.</h2>
        <p>
          Keep the print layout for paper. On a tablet, Viritura fits the music to the screen by changing where each
          line breaks. Compare the printed page with the reflowed part on three portrait screens.
        </p>
      </header>

      <fieldset className="responsive-notation-presets">
        <legend>Choose a portrait screen</legend>
        <div>
          {readerLayouts.layouts.map((option) => (
            <label key={option.id}>
              <input
                type="radio"
                name="notation-tablet"
                checked={layout === option}
                onChange={() => setLayout(option)}
              />
              <span>
                <strong>{option.model}</strong>
                <span>
                  {option.sizeLabel}, {option.widthMm} × {option.heightMm} mm
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="responsive-notation-staff">
        <label htmlFor="responsive-notation-staff">Reflowed staff size</label>
        <input
          id="responsive-notation-staff"
          type="range"
          min={STAFF_RANGE.min}
          max={STAFF_RANGE.max}
          step={STAFF_RANGE.step}
          value={staffMm}
          aria-valuetext={`${staffMm.toFixed(1)} mm`}
          onChange={(event) => setStaffMm(Number(event.target.value))}
        />
        <output htmlFor="responsive-notation-staff">{staffMm.toFixed(1)} mm</output>
        <button
          type="button"
          disabled={staffMm === readerLayouts.staffMm}
          onClick={() => setStaffMm(readerLayouts.staffMm)}
        >
          Reset
        </button>
      </div>
      <p className="responsive-notation-reading" role="status" aria-busy={live.pending}>
        {live.error
          ? `Unable to reflow at ${staffMm.toFixed(1)} mm: ${live.error}`
          : `${layout.model}: the printed page shrinks to a ${layout.pdfStaffMm} mm staff. Reflowed at ${staffMm.toFixed(1)} mm, the first three lines end at measures ${first}, ${second}, and ${third}.`}
      </p>
      <div ref={stageRef} className="responsive-notation-stage">
        <div
          className="responsive-notation-device"
          data-pending={live.pending || undefined}
          style={
            {
              width: bodyWidth,
              height: bodyHeight,
              padding: `${bezelTop}px ${bodyWidth - screenWidth - bezelLeft}px ${bodyHeight - screenHeight - bezelTop}px ${bezelLeft}px`,
              borderRadius: layout.body.radius * scale,
              "--screen-height": `${screenHeight}px`,
              "--bezel-right": `${bodyWidth - screenWidth - bezelLeft}px`,
            } as CSSProperties
          }
        >
          <span className="responsive-notation-camera" aria-hidden="true" />
          <div className="responsive-notation-viewport" style={{ borderRadius: layout.body.screenRadius * scale }}>
            <div
              key={layout.id}
              className="responsive-notation-screen"
              role="region"
              aria-label={`Scrollable score on ${layout.model}`}
              tabIndex={0}
            >
              <div className="responsive-notation-layers">
                <ol className="responsive-notation-print" aria-label={`Printed part pages, ${PART}`}>
                  {PRINT_PAGES.map((page) => (
                    <li key={page}>
                      <img
                        alt={`Printed page ${page}, Breitkopf & Härtel edition`}
                        src={`/responsive-notation/print-${page}.png`}
                        loading="lazy"
                      />
                    </li>
                  ))}
                </ol>
                <img
                  className="responsive-notation-reflow"
                  alt={`Reflowed part, ${PART}`}
                  src={scoreUrl}
                  loading="lazy"
                  style={{ clipPath: `inset(0 0 0 ${splitPx}px)` }}
                />
              </div>
            </div>
            <span className="responsive-notation-tag responsive-notation-tag-print" aria-hidden="true">
              Printed page
            </span>
            <span className="responsive-notation-tag responsive-notation-tag-reflow" aria-hidden="true">
              Reflowed
            </span>
            <WipeDivider split={split} left={splitPx} onSplit={setSplit} />
          </div>
        </div>
      </div>
      <p className="responsive-notation-note">
        The printed page is the public-domain Breitkopf &amp; H&auml;rtel horn part,{" "}
        <a href={print.source}>scanned on IMSLP</a>, with a {print.staffMm} mm staff, scaled to fit the screen as a PDF
        reader would. The reflowed part starts at a {readerLayouts.staffMm} mm staff on every screen, the size of that
        page on a 13-inch iPad Pro. Change the staff size to engrave it again live. All three screens are shown at{" "}
        {percent === 100 ? "actual size" : `${percent}% of actual size`} on a standard display, so they keep their real
        proportions. Scroll the score or <a href={scoreUrl}>open the full-size reflowed part</a>. Screen and body sizes
        come from <a href={layout.specs}>{layout.model} display specs</a>. Frames are drawn to scale, not product
        photos. This is a viewport simulation, not a hardware test.
      </p>
    </section>
  );
}
