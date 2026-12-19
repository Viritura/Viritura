import { useEffect, useRef, useState } from "react";

/** Bezel on each side of the simulated screen, matching `.responsive-notation-screen`. */
const BEZEL_PX = 8;
/** Leave room for the controls above the screen. */
const VIEWPORT_HEIGHT_SHARE = 0.85;

/**
 * One scale for every preset, so screens keep their real relative sizes. It is
 * capped at 1 (actual size on a 96 CSS-pixel-per-inch display) and shrinks to
 * fit the largest screen in the available width and window height.
 */
export function useSharedScreenScale(largest: { readonly width: number; readonly height: number }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const update = () => {
      const fitWidth = (stage.clientWidth - 2 * BEZEL_PX) / largest.width;
      const fitHeight = (window.innerHeight * VIEWPORT_HEIGHT_SHARE - 2 * BEZEL_PX) / largest.height;
      setScale(Math.max(0.1, Math.min(1, fitWidth, fitHeight)));
    };
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    window.addEventListener("resize", update);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [largest.width, largest.height]);

  return { stageRef, scale };
}
