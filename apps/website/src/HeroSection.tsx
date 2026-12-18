import { FeaturePreview } from "./FeaturePreview";
import type { SiteLinks } from "./siteLinks";

export function HeroSection({ links }: { links: SiteLinks }) {
  return (
    <section className="hero">
      <div className="hero-copy">
        <h1>One score, from first note to final handoff.</h1>
        <p>
          Write, refine, review, and publish in one connected notation workspace. Viritura keeps the music coherent
          while the work around it keeps moving.
        </p>
        <div className="hero-buttons">
          <a href={links.app} className="btn btn-primary">
            Open the web editor
          </a>
        </div>
        <p className="hero-proof">Open score format · Git-backed projects · Built for the browser</p>
      </div>
      <FeaturePreview
        src="/diff-viewer-preview.png"
        alt="Two versions of a score side by side, with changed notes highlighted."
        width={602}
        height={282}
        title="Visual score comparison"
        caption="See what changed directly in the music."
        href="#review"
        priority
      />
    </section>
  );
}
