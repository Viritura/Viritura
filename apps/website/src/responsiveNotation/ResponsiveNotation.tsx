import { useState } from "react";
import readerLayouts from "./readerLayouts.json";

export function ResponsiveNotation() {
  const [layout, setLayout] = useState(readerLayouts.layouts[0]!);
  const scoreUrl = `/responsive-notation/${layout.id}.svg`;
  const [first, second, third] = layout.systemStarts.slice(1, 4).map((measure) => measure - 1);

  return (
    <section className="responsive-notation" id="responsive-notation" aria-labelledby="responsive-notation-title">
      <header className="section-heading">
        <h2 id="responsive-notation-title">Same part. Different screen.</h2>
        <p>
          Keep the print layout for paper. On a tablet, Viritura fits the music to the screen by changing where each
          line breaks. Try the same Beethoven horn part on three portrait screens.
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

      <p className="responsive-notation-reading" role="status">
        {layout.model}: first three lines end at measures {first}, {second}, and {third}.
      </p>
      <div
        key={layout.id}
        className="responsive-notation-screen"
        role="region"
        aria-label={`Scrollable score on ${layout.model}`}
        tabIndex={0}
        style={{ aspectRatio: `${layout.width} / ${layout.height}`, width: Math.round(layout.width * 0.62) }}
      >
        <img alt="Beethoven, Symphony No. 5, first movement, Horn in E-flat 1" src={scoreUrl} loading="lazy" />
      </div>
      <p className="responsive-notation-note">
        Scroll the score or <a href={scoreUrl}>open the full-size part</a>. Screen proportions come from{" "}
        <a href={layout.specs}>{layout.model} display specs</a>. This is a viewport simulation, not a hardware test.
      </p>
    </section>
  );
}
