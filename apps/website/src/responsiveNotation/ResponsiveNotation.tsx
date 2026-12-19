import { useState } from "react";
import readerLayouts from "./readerLayouts.json";
import { useSharedScreenScale } from "./useSharedScreenScale";

const LARGEST = {
  width: Math.max(...readerLayouts.layouts.map(({ width }) => width)),
  height: Math.max(...readerLayouts.layouts.map(({ height }) => height)),
};
const PRINT_PAGES = Array.from({ length: readerLayouts.print.pageCount }, (_, index) => index + 1);
const PART = "Beethoven, Symphony No. 5, first movement, Horn in E-flat 1";

export function ResponsiveNotation() {
  const [layout, setLayout] = useState(readerLayouts.layouts[0]!);
  const [reflowShare, setReflowShare] = useState(50);
  const { stageRef, scale } = useSharedScreenScale(LARGEST);
  const scoreUrl = `/responsive-notation/${layout.id}.svg`;
  const [first, second, third] = layout.systemStarts.slice(1, 4).map((measure) => measure - 1);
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

      <label className="responsive-notation-wipe">
        <span>Printed page</span>
        <input
          type="range"
          min={0}
          max={100}
          value={reflowShare}
          aria-valuetext={`${100 - reflowShare}% printed page, ${reflowShare}% reflowed`}
          onChange={(event) => setReflowShare(Number(event.target.value))}
        />
        <span>Reflowed</span>
      </label>
      <p className="responsive-notation-reading" role="status">
        {layout.model}: the printed page shrinks to a {layout.pdfStaffMm} mm staff. Reflowed at {readerLayouts.staffMm}{" "}
        mm, the first three lines end at measures {first}, {second}, and {third}.
      </p>
      <div ref={stageRef} className="responsive-notation-stage">
        <div
          key={layout.id}
          className="responsive-notation-screen"
          role="region"
          aria-label={`Scrollable score on ${layout.model}`}
          tabIndex={0}
          style={{ width: layout.width * scale, height: layout.height * scale }}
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
              style={{ clipPath: `inset(0 0 0 ${100 - reflowShare}%)` }}
            />
            <span className="responsive-notation-divider" style={{ left: `${100 - reflowShare}%` }} />
          </div>
        </div>
      </div>
      <p className="responsive-notation-note">
        The printed page is the public-domain Breitkopf &amp; H&auml;rtel horn part,{" "}
        <a href={print.source}>scanned on IMSLP</a>, with a {print.staffMm} mm staff, scaled to fit the screen as a PDF
        reader would. The reflowed part uses a {readerLayouts.staffMm} mm staff on every screen, the size of that page{" "}
        on a 13-inch iPad Pro. All three screens are shown at{" "}
        {percent === 100 ? "actual size" : `${percent}% of actual size`} on a standard display, so they keep their real
        proportions. Scroll the score or <a href={scoreUrl}>open the full-size reflowed part</a>. Screen sizes come from{" "}
        <a href={layout.specs}>{layout.model} display specs</a>. This is a viewport simulation, not a hardware test.
      </p>
    </section>
  );
}
