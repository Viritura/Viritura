import { useCallback, useState } from "react";
import { InteractiveScoreDemo } from "./InteractiveScoreDemo";

export function HomeScoreDemo() {
  const [scoreSettled, setScoreSettled] = useState(false);

  const markScoreSettled = useCallback(() => setScoreSettled(true), []);

  return (
    <section className="score-demo" id="score-demo" aria-labelledby="score-demo-title">
      <div className="score-demo-copy">
        <p className="score-demo-kicker">Try writing in the condensed score</p>
        <h2 id="score-demo-title">Four players. Two staves. Always in sync.</h2>
        <p>
          The low brass from Respighi&rsquo;s <cite>The Fountains of Rome</cite>, from rehearsal 11 to rehearsal 14:
          each black staff condenses the two blue parts beneath it, choosing a 2, 1., 2., or divided voices from the
          music itself. Scroll through the passage, pick a note length, then click or tap any staff to write. On a
          condensed staff, choose a 2, 1., or 2. to decide who plays it.
        </p>
      </div>
      <div className="score-demo-card" data-ready={scoreSettled}>
        <div className="score-demo-stage">
          <InteractiveScoreDemo onSettled={markScoreSettled} />
        </div>
      </div>
    </section>
  );
}
