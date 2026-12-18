import { useState } from "react";
import { FeaturePreview } from "./FeaturePreview";

const slides = [
  {
    label: "Review",
    image: "diff-viewer-preview",
    alt: "Before and after scores highlight an accent added to the clarinet part.",
    caption: "See what changed in the score",
    href: "#review",
  },
  {
    label: "Note entry",
    image: "fast-workflow-preview",
    alt: "A wheel of dynamic markings, from pianississimo to fortississimo, surrounds the selected note.",
    caption: "Explore the writing workflow",
    href: "#input",
  },
  {
    label: "Condensing",
    image: "condensing-preview",
    alt: "A condensed horn staff above separate Horn 1 and Horn 2 staves in the score editor.",
    caption: "See how score and parts stay in sync",
    href: "#parts",
  },
  {
    label: "Live rooms",
    image: "live-share-preview",
    alt: "Two collaborators' colored cursors mark different measures on the flute staves.",
    caption: "Explore live collaboration",
    href: "#review",
  },
  {
    label: "Click sessions",
    image: "click-session-preview",
    alt: "The click session shows rehearsal marks above the score and tempo and count-in controls below.",
    caption: "Explore click sessions",
    href: "#recording",
  },
] as const;

export function HeroCarousel() {
  const [active, setActive] = useState<(typeof slides)[number]>(slides[0]);

  return (
    <div className="hero-carousel" role="group" aria-label="Featured workflows">
      <div id="hero-workflow-preview" aria-live="polite">
        <FeaturePreview
          key={active.image}
          image={active.image}
          alt={active.alt}
          caption={active.caption}
          href={active.href}
          priority={active === slides[0]}
        />
      </div>
      <div className="hero-carousel-controls">
        {slides.map((slide) => (
          <button
            key={slide.image}
            type="button"
            aria-controls="hero-workflow-preview"
            aria-pressed={slide === active}
            onClick={() => setActive(slide)}
          >
            {slide.label}
          </button>
        ))}
      </div>
    </div>
  );
}
