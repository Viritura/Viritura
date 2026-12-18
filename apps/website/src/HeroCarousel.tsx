import { useEffect, useState, useSyncExternalStore } from "react";
import { FeaturePreview } from "./FeaturePreview";

const ROTATION_INTERVAL_MS = 6500;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeToReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function prefersReducedMotion() {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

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
  const [activeIndex, setActiveIndex] = useState(0);
  const [rotationOverride, setRotationOverride] = useState<boolean>();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const reducedMotion = useSyncExternalStore(subscribeToReducedMotion, prefersReducedMotion, () => true);
  const rotationEnabled = rotationOverride ?? !reducedMotion;
  const rotating = rotationEnabled && !hovered && !focused;
  const active = slides[activeIndex]!;

  useEffect(() => {
    if (!rotating) return;
    const timer = window.setInterval(() => {
      setActiveIndex((index) => (index + 1) % slides.length);
    }, ROTATION_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [rotating]);

  return (
    <div
      className="hero-carousel"
      role="group"
      aria-label="Featured workflows"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <div id="hero-workflow-preview" aria-live={rotating ? "off" : "polite"}>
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
        {slides.map((slide, index) => (
          <button
            key={slide.image}
            type="button"
            aria-controls="hero-workflow-preview"
            aria-pressed={slide === active}
            onClick={() => {
              setActiveIndex(index);
              setRotationOverride(false);
            }}
          >
            {slide.label}
          </button>
        ))}
        <button type="button" onClick={() => setRotationOverride(!rotationEnabled)}>
          {rotationEnabled ? "Pause rotation" : "Start rotation"}
        </button>
      </div>
    </div>
  );
}
