import { useCallback, useState } from "react";
import { InteractiveScoreDemo } from "./InteractiveScoreDemo";

export function HomeScoreDemo() {
  const [scoreSettled, setScoreSettled] = useState(false);

  const markScoreSettled = useCallback(() => setScoreSettled(true), []);

  return (
    <section className="score-demo" id="score-demo" aria-labelledby="score-demo-title">
      <div className="score-demo-copy">
        <p className="score-demo-kicker">Try writing in the condensed score</p>
        <h2 id="score-demo-title">Three staves. One score.</h2>
        <p>
          Pick a note length and click a staff to write. The top staff writes to both flutes. Write on either blue staff
          to change just that part and watch the condensed staff update.
        </p>
      </div>
      <div className="score-demo-card">
        <div className="score-demo-toolbar">
          <span className="preview-dot" aria-hidden="true" />
          <span className="preview-title">Two flutes, condensed</span>
          <span className="preview-pill">Interactive sample</span>
        </div>
        <div className="score-demo-stage" data-ready={scoreSettled}>
          <img
            src="/condensing-preview.webp"
            alt="A condensed staff above two individual instrument parts."
            width={1600}
            height={900}
            loading="lazy"
            decoding="async"
          />
          <InteractiveScoreDemo onSettled={markScoreSettled} />
        </div>
      </div>
    </section>
  );
}
