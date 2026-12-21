import type { ReactNode } from "react";
import type { SiteLinks } from "./siteLinks";

export function HeroSection({ links, children }: { links: SiteLinks; children: ReactNode }) {
  return (
    <section className="hero">
      <div className="hero-copy">
        <h1>One score, from first note to final handoff.</h1>
        <p>
          Viritura is free music notation software for writing, engraving, and sharing scores. Get music to players
          faster, with parts for print and notation that reflows to fit the screen.
        </p>
        <div className="hero-buttons">
          <a href={links.app} className="btn btn-primary">
            Open the web editor
          </a>
        </div>
        <p className="hero-proof">Open score format · Git-backed projects · Built for the browser</p>
      </div>
      {children}
    </section>
  );
}
