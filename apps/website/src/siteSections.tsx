import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { FeaturePreview } from "./FeaturePreview";
import pageTurnExample from "./pageTurnExample.json";
import { SCORE_PAGE_HEIGHT, SCORE_PAGE_WIDTH, usePageTurnScoreZoom } from "./pageTurnScoreZoom";
import type { SiteLinks } from "./siteLinks";
import { VirituraLogo } from "./siteShared";

const workflowOutcomes = [
  {
    context: "Across revisions",
    title: "Know exactly what changed.",
    desc: "Git-backed history and visual score comparison keep every revision readable, recoverable, and in musical context.",
  },
  {
    context: "Across collaborators",
    title: "Discuss the music inside the music.",
    desc: "Live rooms, shared presence, and selections keep feedback attached to the passage instead of scattered across messages.",
  },
  {
    context: "Across deliverables",
    title: "Keep every view in agreement.",
    desc: "Full score, condensed score, and part layouts stay connected to one musical source through rehearsal and export.",
  },
];

const scorePartsSteps = [
  "Write directly into the full score, condensed score, or an individual part.",
  "See every edit resolve back to the same musical source.",
  "Let condensing and staff visibility adapt independently by system.",
  "Prepare and export every layout without reconciling duplicate files.",
];

const inputHighlights = [
  "Radial commands keep the next musical choice near the insertion point.",
  "Filter-first search gets you to the exact marking without browsing.",
  "Mode-aware shortcuts reduce hand travel across repeated edits.",
];

interface SiteNavProps {
  links: SiteLinks;
}

const mnxViewerUrl = "https://marketplace.visualstudio.com/items?itemName=Viritura.mnx-viewer";

export function SiteNav({ links }: SiteNavProps) {
  const [mnxMenuOpen, setMnxMenuOpen] = useState(false);
  const mnxMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!mnxMenuRef.current?.contains(event.target as Node)) setMnxMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, []);

  const closeWhenFocusLeaves = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.relatedTarget || !event.currentTarget.contains(event.relatedTarget)) setMnxMenuOpen(false);
  };
  const closeOnEscape = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    flushSync(() => setMnxMenuOpen(false));
    mnxMenuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  };

  return (
    <nav className="nav">
      <a href="/" className="nav-logo" aria-label="Viritura home">
        <VirituraLogo />
      </a>
      <div className="nav-links" aria-label="Site navigation">
        <div
          ref={mnxMenuRef}
          className="nav-menu"
          onMouseEnter={() => setMnxMenuOpen(true)}
          onMouseLeave={() => setMnxMenuOpen(false)}
          onFocus={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setMnxMenuOpen(true);
          }}
          onBlur={closeWhenFocusLeaves}
          onKeyDown={closeOnEscape}
        >
          <span className="nav-menu-trigger">
            <a href="/mnx" onClick={() => setMnxMenuOpen(false)}>
              MNX
            </a>
            <button
              type="button"
              aria-label="Show MNX links"
              aria-expanded={mnxMenuOpen}
              aria-controls="mnx-nav-menu"
              onClick={() => setMnxMenuOpen((open) => !open)}
            >
              <span className="nav-menu-chevron" aria-hidden="true" />
            </button>
          </span>
          <div id="mnx-nav-menu" className="nav-submenu" hidden={!mnxMenuOpen}>
            <a href="/mnx/playground">Playground</a>
            <a href="/mnx/examples">Example library</a>
            <a href="/mnx/feature-support">Feature support</a>
            <a href="/mnx/mxl-converter">MusicXML converter</a>
            <a href={mnxViewerUrl} target="_blank" rel="noopener noreferrer">
              VS Code extension
            </a>
          </div>
        </div>
        <a href={links.docs}>Docs</a>
        <a href={links.developers}>Developers</a>
        <a href={links.app} className="btn btn-primary btn-nav">
          Open editor
        </a>
      </div>
    </nav>
  );
}

export function CollaborationValueStrip() {
  return (
    <section className="value-strip" aria-label="Viritura workflow">
      <span>Draft</span>
      <i />
      <span>Refine</span>
      <i />
      <span>Review</span>
      <i />
      <span>Prepare</span>
      <i />
      <span>Publish</span>
    </section>
  );
}

export function WorkflowSection() {
  return (
    <section className="workflow" id="for-your-work">
      <div className="section-heading section-heading-wide">
        <h2>Keep the work around the score connected.</h2>
        <p>
          Revisions, feedback, and parts often split into separate files and conversations. Viritura keeps them anchored
          to the same music.
        </p>
      </div>
      <div className="audience-outcomes">
        {workflowOutcomes.map((outcome) => (
          <article key={outcome.context} className="audience-outcome">
            <span>{outcome.context}</span>
            <h3>{outcome.title}</h3>
            <p>{outcome.desc}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

export function InputSection({ links }: { links: SiteLinks }) {
  return (
    <section className="input-section" id="input">
      <div className="input-visual">
        <FeaturePreview
          image="fast-workflow-preview"
          alt="A wheel of dynamic markings, from pianississimo to fortississimo, surrounds the selected note."
          title="Fast note entry"
          caption="Reach common markings without leaving the passage."
        />
      </div>
      <div className="input-copy">
        <h2>Stay in the passage.</h2>
        <p>
          Notation is hundreds of small decisions made in sequence. Viritura keeps common commands near the selection,
          lets you filter directly to the exact marking, and gives repeated work a keyboard rhythm.
        </p>
        <div className="input-highlights" aria-label="Fast input workflow highlights">
          {inputHighlights.map((highlight) => (
            <div key={highlight} className="input-highlight">
              <span className="status-dot" />
              <span>{highlight}</span>
            </div>
          ))}
        </div>
        <div className="mcp-note">
          <strong>Connect your tools to the score.</strong>
          <span>
            Connect an MCP-compatible client to inspect music, analyze harmony, and propose changes. Every proposal
            returns for visual review, never a silent direct write.
          </span>
        </div>
        <a href={links.app} className="btn btn-primary">
          Try the writing flow
        </a>
      </div>
    </section>
  );
}

export function PartsSection({ links }: { links: SiteLinks }) {
  return (
    <section className="parts-section" id="parts">
      <div className="parts-copy">
        <p className="parts-claim">An industry first in music notation</p>
        <h2>Edit any view. Keep one score.</h2>
        <p>
          Viritura&rsquo;s bidirectional condensing lets you write directly into the condensed conductor score or an
          individual part. Every edit changes the same underlying music, so neither view becomes a disposable output or
          a disconnected copy.
        </p>
        <a href={links.app} className="btn btn-primary">
          Try bidirectional condensing
        </a>
      </div>
      <div className="parts-visual">
        <FeaturePreview
          image="condensing-preview"
          alt="A condensed horn staff above separate Horn 1 and Horn 2 staves in the score editor."
          title="Score and parts"
          caption="Edit either view and keep both in sync."
        />
        <div className="steps-panel parts-steps" aria-label="Score and parts workflow">
          {scorePartsSteps.map((step, index) => (
            <div key={step} className="step-row">
              <span className="step-number">{index + 1}</span>
              <span>{step}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function PageTurnScore({ src, label }: { src: string; label: string }) {
  return (
    <a className="page-turn-score-link" href={src} aria-label={`Open full-size score: ${label}`}>
      <img
        className="page-turn-score"
        src={src}
        alt=""
        width={SCORE_PAGE_WIDTH}
        height={SCORE_PAGE_HEIGHT}
        loading="lazy"
        decoding="async"
      />
    </a>
  );
}

function PageTurnLayout({ layout }: { layout: typeof pageTurnExample.baseline }) {
  return (
    <ol className="page-turn-pages" role="list">
      {layout.pages.map((src, index) => {
        const page = index + 1;
        const turn = layout.turns.find((entry) => entry.page === page);
        return (
          <li key={src}>
            <PageTurnScore src={src} label={`unplanned layout, page ${page}`} />
            <p>Page {page}</p>
            {turn && (
              <p className={turn.seconds === 0 ? "page-turn-tight" : "page-turn-window"}>
                {turn.seconds === 0 ? "Turn while playing" : `Turn: ${turn.seconds} seconds`}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function PlannedPageTurnSpreads() {
  const { pages, turns } = pageTurnExample.planned;
  // The title page stands alone; later pages pair as left/right facing pages,
  // keeping any unpaired final page as its own group.
  const spreads: string[][] = [pages.slice(0, 1)];
  for (let index = 1; index < pages.length; index += 2) {
    spreads.push(pages.slice(index, index + 2));
  }

  return (
    <ol className="page-turn-planned-spreads" aria-label="Planned facing pages" role="list">
      {spreads.map((spread, index) => {
        const firstPage = index === 0 ? 1 : index * 2;
        const lastPage = firstPage + spread.length - 1;
        const turn = turns.find(({ page }) => page === lastPage);
        const label =
          index === 0 ? "Title page" : firstPage === lastPage ? `Page ${firstPage}` : `Pages ${firstPage}–${lastPage}`;

        return (
          <li key={firstPage}>
            <figure>
              <div className={spread.length === 2 ? "page-turn-spread" : "page-turn-single"}>
                {spread.map((src, offset) => (
                  <PageTurnScore
                    key={src}
                    src={src}
                    label={index === 0 ? "planned layout, title page" : `planned layout, page ${firstPage + offset}`}
                  />
                ))}
              </div>
              <figcaption>
                <p>{label}</p>
                {turn && <p className="page-turn-spread-window">{turn.seconds} seconds to turn</p>}
              </figcaption>
            </figure>
          </li>
        );
      })}
    </ol>
  );
}

export function PageTurnsSection() {
  const sectionRef = usePageTurnScoreZoom();
  const { baseline, planned, candidates, comfortableSeconds, planner, manualSpread, plannedSpread } = pageTurnExample;
  const chosenPath = candidates
    .filter(({ chosen }) => chosen)
    .map(({ label }) => label)
    .join(" and ");

  return (
    <section ref={sectionRef} className="page-turns-explainer" id="page-turns" aria-labelledby="page-turns-heading">
      <header className="section-heading">
        <h2 id="page-turns-heading">
          Automatic page turns that <em>actually</em> make sense.
        </h2>
        <p>
          Viritura plans turns across the whole part, so a good turn early on doesn&rsquo;t cost you a bad one later.
        </p>
      </header>

      <div className="page-turn-step">
        <h3>01 / Start with the whole part</h3>
        <p>Filling pages in order leaves the first turn in the middle of a passage.</p>
        <p>The lettered markers show rests of {comfortableSeconds} seconds or more at the marked tempo.</p>
        <p>Open any page to see the full-size score.</p>
        <PageTurnLayout layout={baseline} />
      </div>

      <div className="page-turn-step page-turn-planner">
        <h3>02 / Compare possible layouts</h3>
        <p>
          One turn changes what&rsquo;s possible at the next. Viritura weighs sequences of turns, not just nearby rests.
        </p>
        <figure>
          <img src={planner} alt="" width={776} height={124} loading="lazy" decoding="async" />
          <figcaption>The highlighted route uses rests {chosenPath}.</figcaption>
        </figure>
        <ul className="page-turn-candidates" aria-label="Candidate rest lengths" role="list">
          {candidates.map(({ label, seconds, chosen }) => (
            <li key={label}>
              {chosen ? (
                <strong>
                  {label}: {seconds} seconds
                </strong>
              ) : (
                <span>
                  {label}: {seconds} seconds
                </span>
              )}
            </li>
          ))}
        </ul>
        <dl>
          <div>
            <dt>Time to turn</dt>
            <dd>How much rest the player gets at tempo, on every pass through a repeat.</dd>
          </div>
          <div>
            <dt>Facing pages</dt>
            <dd>Which breaks require the player to turn the sheet.</dd>
          </div>
          <div>
            <dt>Room on the page</dt>
            <dd>Whether each page has enough music without crowding the staves.</dd>
          </div>
        </dl>
      </div>

      <div className="page-turn-step">
        <h3>03 / Give the player time to turn</h3>
        <p>
          Same music, new breaks. A title page shifts which pages face each other, and both turns land in long rests.
        </p>
        <PlannedPageTurnSpreads />
      </div>

      <div className="page-turn-step">
        <h3>04 / Balance facing pages</h3>
        <p>
          The same turn can leave one page nearly empty. Planning ahead lets Viritura share the music across the spread.
        </p>
        <div className="page-turn-spreads">
          <figure>
            <div className="page-turn-spread">
              {manualSpread.map((src, index) => (
                <PageTurnScore key={src} src={src} label={`manual break, page ${index + 1}`} />
              ))}
            </div>
            <figcaption>Manual break: one full page and two widely spaced lines on the other.</figcaption>
          </figure>
          <figure>
            <div className="page-turn-spread">
              {plannedSpread.map((page) => (
                <PageTurnScore key={page} src={planned.pages[page - 1]} label={`balanced spread, page ${page}`} />
              ))}
            </div>
            <figcaption>Viritura: a comfortably filled spread at the same turn.</figcaption>
          </figure>
        </div>
      </div>
      <p className="page-turn-credit">
        Beethoven, <cite>Symphony No. 5</cite>, first movement, Horn in E-flat 1. Engraved by Viritura.
      </p>
      <img
        className="page-turn-score-zoom"
        popover="auto"
        aria-hidden="true"
        alt=""
        width={SCORE_PAGE_WIDTH}
        height={SCORE_PAGE_HEIGHT}
      />
    </section>
  );
}

export function ReviewSection() {
  return (
    <section className="collaboration" id="review">
      <div className="collaboration-previews">
        <FeaturePreview
          image="revision-review-detail"
          alt="Before and after scores highlight an accent added to the clarinet part."
          title="Revision review"
          caption="Compare drafts measure by measure."
        />
        <FeaturePreview
          image="version-history-preview"
          alt="The editor’s Versions tab lists saved clarinet revisions beside the before and after scores."
          title="Version history"
          caption="Pick a saved draft and see what changed."
        />
      </div>
      <div className="collaboration-copy">
        <h2>Review belongs in the score.</h2>
        <p className="collaboration-lede">
          Stop translating musical changes through screenshots, filenames, and message threads. Viritura keeps review
          attached to the score.
        </p>
        <div className="collaboration-points">
          <div>
            <h3>See the change</h3>
            <p>Visual score diff and measure-level review make revisions legible in context.</p>
          </div>
          <div>
            <h3>Keep the history</h3>
            <p>Git-backed projects preserve drafts so creative decisions stay comparable and recoverable.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

export function LiveShareSection() {
  return (
    <section className="collaboration collaboration-live" id="live-share">
      <div className="collaboration-copy">
        <h2>Work in the same score.</h2>
        <p className="collaboration-lede">
          Share a live room to edit together and see where everyone is working, right on the staves.
        </p>
        <p className="collaboration-note">
          Live-room hosting currently requires a Chromium browser. Cloud-backed project sync remains in development.
        </p>
      </div>
      <FeaturePreview
        image="live-share-preview"
        alt="Two collaborators' colored cursors mark different measures on the flute staves."
        title="Live score room"
        caption="Follow each other’s edits without leaving the score."
      />
    </section>
  );
}

export function OpenApproachSection() {
  return (
    <section className="open-approach" id="open-format">
      <div className="open-approach-heading">
        <h2>Your scores should outlive the software that made them.</h2>
        <p>Open format. Git-backed. No dead-end files.</p>
        <a className="btn btn-primary open-approach-action" href="/mnx/mxl-converter">
          Convert MusicXML to MNX
        </a>
      </div>
      <div className="open-approach-copy">
        <p>
          From SCORE&rsquo;s decline to Finale&rsquo;s discontinuation, proprietary notation formats have repeatedly
          stranded musicians&rsquo; work.
        </p>
        <p>
          Viritura stores scores as{" "}
          <a href="https://mnx.formats.music/docs/" target="_blank" rel="noopener noreferrer">
            MNX, an open music notation format
          </a>{" "}
          from the W3C Music Notation Community Group. Projects are git-backed, so access to your work does not depend
          on Viritura being the last app standing.
        </p>
        <p>
          To support MNX adoption, Viritura provides interactive examples and browser-based tools covering the standard,
          Viritura extensions, and common engraving behavior. <a href="/mnx">Explore Viritura&rsquo;s MNX projects</a>.
        </p>
      </div>
    </section>
  );
}

export function FinalCtaSection({ links }: { links: SiteLinks }) {
  return (
    <section className="final-cta">
      <h2>Your next draft can stay connected.</h2>
      <p>
        Open the editor in your browser and start blank, use a working sample, or import MusicXML. No download required.
      </p>
      <div className="hero-buttons final-buttons">
        <a href={links.app} className="btn btn-primary">
          Open the web editor
        </a>
      </div>
    </section>
  );
}

export function SiteFooter({ links }: { links: SiteLinks }) {
  return (
    <footer className="footer">
      <span>© {new Date().getFullYear()} Viritura. Built on open standards.</span>
      <div className="footer-links">
        <a href={links.github} target="_blank" rel="noopener noreferrer">
          GitHub
        </a>
        <a href={links.docs}>Docs</a>
        <a href={links.developers}>Developers</a>
        <a href={links.app}>Editor</a>
      </div>
    </footer>
  );
}
