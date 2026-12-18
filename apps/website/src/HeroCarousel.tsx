import { useEffect, useState, useSyncExternalStore } from "react";
import { FeaturePreview } from "./FeaturePreview";

const ROTATION_INTERVAL_MS = 6500;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const PREVIEW_ID = "hero-workflow-preview";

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
    title: "Score and parts",
    image: "condensing-preview",
    alt: "A condensed horn staff above separate Horn 1 and Horn 2 staves in the score editor.",
    caption: "See how score and parts stay in sync",
    href: "#parts",
  },
  {
    title: "Revision review",
    image: "revision-review-detail",
    alt: "Before and after scores highlight an accent added to the clarinet part.",
    caption: "See what changed in the score",
    href: "#review",
  },
  {
    title: "Fast note entry",
    image: "fast-workflow-preview",
    alt: "A wheel of dynamic markings, from pianississimo to fortississimo, surrounds the selected note.",
    caption: "Explore the writing workflow",
    href: "#input",
  },
  {
    title: "Live score room",
    image: "live-share-preview",
    alt: "Two collaborators' colored cursors mark different measures on the flute staves.",
    caption: "Explore live collaboration",
    href: "#live-share",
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
      <FeaturePreview
        imageId={PREVIEW_ID}
        image={active.image}
        alt={active.alt}
        title={active.title}
        caption={active.caption}
        captionLive={rotating ? "off" : "polite"}
        href={active.href}
        priority={active === slides[0]}
        captionActions={
          <div className="hero-carousel-controls">
            <div className="hero-carousel-slides" role="group" aria-label="Choose a workflow">
              {slides.map((slide, index) => (
                <button
                  key={slide.image}
                  type="button"
                  aria-controls={`${PREVIEW_ID} ${PREVIEW_ID}-caption`}
                  aria-label={slide.title}
                  aria-pressed={slide === active}
                  onClick={() => {
                    setActiveIndex(index);
                    setRotationOverride(false);
                  }}
                />
              ))}
            </div>
            <button
              className="hero-carousel-rotation"
              type="button"
              aria-label={rotationEnabled ? "Pause rotation" : "Start rotation"}
              onClick={() => setRotationOverride(!rotationEnabled)}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d={rotationEnabled ? "M4 3h3v10H4zm5 0h3v10H9z" : "M5 3l8 5-8 5z"} />
              </svg>
            </button>
            <div className="hero-carousel-progress" aria-hidden="true">
              {rotating && <span key={active.image} />}
            </div>
          </div>
        }
      />
    </div>
  );
}
