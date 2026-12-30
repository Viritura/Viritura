import { useCallback, useState } from "react";
import { InteractiveScoreDemo } from "./InteractiveScoreDemo";

export function HomeScoreDemo({ editorUrl }: { readonly editorUrl: string }) {
  const [scoreSettled, setScoreSettled] = useState(false);

  const markScoreSettled = useCallback(() => setScoreSettled(true), []);

  return (
    <section className="score-demo" id="parts" aria-labelledby="score-demo-title">
      <div className="score-demo-copy">
        <p className="score-demo-kicker">
          Bidirectional condensing <span className="score-demo-tag">Interactive demo</span>
        </p>
        <h2 id="score-demo-title">Edit any view. Keep one score.</h2>
        <p>
          One score, two views. The black staves are the conductor&rsquo;s score; the blue staves below show the
          individual players. Edit either view and the other updates.
        </p>
        <p>
          Try it on Respighi&rsquo;s <cite>The Fountains of Rome</cite>. Pick a note length, then hover and click to
          write. Use the augmentation dot toggle to extend the chosen length. On a black staff, <strong>a 2</strong>{" "}
          writes to both players and <strong>1.</strong> or <strong>2.</strong> writes to just one. To remove a note,
          switch to <strong>Select</strong>, click the note, and press Delete. Pan with a middle-button drag,
          Shift-drag, or Shift-scroll.
        </p>
      </div>
      <div className="score-demo-card" id="score-demo" data-ready={scoreSettled}>
        <div className="score-demo-stage">
          <InteractiveScoreDemo onSettled={markScoreSettled} />
        </div>
      </div>
      <div className="score-demo-footer">
        <a href={editorUrl} className="btn btn-primary">
          Edit a full score in the editor
        </a>
      </div>
    </section>
  );
}
