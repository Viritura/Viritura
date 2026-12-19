import { useCallback, useState } from "react";
import { InteractiveScoreDemo } from "./InteractiveScoreDemo";

export function HomeScoreDemo({ editorUrl }: { readonly editorUrl: string }) {
  const [scoreSettled, setScoreSettled] = useState(false);

  const markScoreSettled = useCallback(() => setScoreSettled(true), []);

  return (
    <section className="score-demo" id="parts" aria-labelledby="score-demo-title">
      <div className="score-demo-copy">
        <p className="score-demo-kicker">Bidirectional condensing</p>
        <h2 id="score-demo-title">Edit any view. Keep one score.</h2>
        <p>
          Change a note in the condensed conductor score and the players&rsquo; parts update. Edit a part and the
          conductor score updates too. There&rsquo;s one score, not a set of copies to keep in sync.
        </p>
        <p>
          <strong>Try it below.</strong> In this passage from Respighi&rsquo;s <cite>The Fountains of Rome</cite>, each
          black staff combines the two blue parts beneath it. Pick a note length and add a note on any staff. On a black
          staff, choose <strong>a 2</strong> for both players or <strong>1.</strong> or <strong>2.</strong> for one.
          Watch the other view update as you write.
        </p>
      </div>
      <div className="score-demo-card" id="score-demo" data-ready={scoreSettled}>
        <div className="score-demo-stage">
          <InteractiveScoreDemo onSettled={markScoreSettled} />
        </div>
      </div>
      <div className="score-demo-footer">
        <a href={editorUrl} className="btn btn-primary">
          Open the editor
        </a>
      </div>
    </section>
  );
}
