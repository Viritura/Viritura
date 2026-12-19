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
/** Droplet notch on the right screen edge: flared shoulders into a rounded tip. */
function notchPath(depth: number, length: number): string {
  const u = length / 12;
  return `M${depth} 0C${depth} ${2.5 * u} 0 ${3 * u} 0 ${6 * u}S${depth} ${9.5 * u} ${depth} ${length}Z`;
}

const STAFF_RANGE = { min: 4, max: 8, step: 0.5 };

export function ResponsiveNotation() {
  const [layout, setLayout] = useState(readerLayouts.layouts[0]!);
  const [split, setSplit] = useState(50);
  const [staffMm, setStaffMm] = useState(readerLayouts.staffMm);
  const { stageRef, scale } = useSharedScreenScale(LARGEST);
  const live = useLiveReflow(layout, staffMm, readerLayouts.staffMm);
  const scoreUrl = live.reflow?.src ?? `/responsive-notation/${layout.id}.svg`;

  // Whole CSS pixels keep the wipe edge and divider line on the same pixel column.
  const screenWidth = Math.round(layout.width * scale);
  const screenHeight = Math.round(layout.height * scale);
  const splitPx = Math.round((split / 100) * screenWidth);
  const bodyWidth = Math.round(layout.body.width * scale);
  const bodyHeight = Math.round(layout.body.height * scale);
  const bezelLeft = Math.round((bodyWidth - screenWidth) / 2);
  const bezelTop = Math.round((bodyHeight - screenHeight) / 2);
  const bezelRight = bodyWidth - screenWidth - bezelLeft;
  const { body } = layout;
  const notch = "notch" in body ? body.notch : undefined;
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
                <span>{option.sizeLabel}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="responsive-notation-staff">
        <label htmlFor="responsive-notation-staff">Reflowed staff size</label>
        <span aria-hidden="true">Smaller</span>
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
        <span aria-hidden="true">Larger</span>
      </div>
      <p className="responsive-notation-reading" role="status" aria-busy={live.pending}>
        {live.error ? `Unable to reflow the part: ${live.error}` : ""}
      </p>
      <div ref={stageRef} className="responsive-notation-stage">
        <div
          className="responsive-notation-device"
          data-pending={live.pending || undefined}
          data-finish={body.finish}
          style={
            {
              width: bodyWidth,
              height: bodyHeight,
              borderWidth: body.rim * scale,
              borderRadius: body.radius * scale,
              // Border-box padding is measured inside the rim.
              padding: [bezelTop, bezelRight, bodyHeight - screenHeight - bezelTop, bezelLeft]
                .map((bezel) => `${bezel - body.rim * scale}px`)
                .join(" "),
              "--screen-height": `${screenHeight}px`,
              "--bezel-right": `${bezelRight - body.rim * scale}px`,
            } as CSSProperties
          }
        >
          {body.sensors.map(({ offset, size, kind, edge }) => (
            <span
              key={offset}
              className="responsive-notation-sensor"
              data-kind={kind}
              aria-hidden="true"
              style={{
                width: size * scale,
                height: size * scale,
                marginTop: offset * scale,
                ...(edge !== null && { right: `calc(var(--bezel-right) - ${edge * scale}px)` }),
              }}
            />
          ))}
          <div className="responsive-notation-viewport" style={{ borderRadius: body.screenRadius * scale }}>
            {notch && (
              <svg
                className="responsive-notation-notch"
                viewBox={`0 0 ${notch.depth} ${notch.length}`}
                preserveAspectRatio="none"
                aria-hidden="true"
                style={{ width: notch.depth * scale, height: notch.length * scale }}
              >
                <path d={notchPath(notch.depth, notch.length)} />
              </svg>
            )}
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
        <a href={print.source}>scanned on IMSLP</a>, scaled to fit the screen as a PDF reader would. The reflowed part
        starts a little larger than that page on a 13-inch iPad Pro, and is engraved again live when you change it. All
        three screens are shown at {percent === 100 ? "actual size" : `${percent}% of actual size`} on a standard
        display, so they keep their real proportions. Scroll the score or{" "}
        <a href={scoreUrl}>open the full-size reflowed part</a>. Screen and body sizes come from{" "}
        <a href={layout.specs}>{layout.model} display specs</a>. Frames are drawn to scale, not product photos. This is
        a viewport simulation, not a hardware test.
      </p>
    </section>
  );
}
