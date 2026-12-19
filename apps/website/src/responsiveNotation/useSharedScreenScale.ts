import { useEffect, useRef, useState } from "react";

/** Leave room for the controls above the screen. */
const VIEWPORT_HEIGHT_SHARE = 0.85;

/**
 * One scale for every preset, so screens keep their real relative sizes. It is
 * capped at 1 (actual size on a 96 CSS-pixel-per-inch display) and shrinks to
 * fit the largest device in the available width and window height.
 */
export function useSharedScreenScale(largest: { readonly width: number; readonly height: number }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const update = () => {
      const fitWidth = stage.clientWidth / largest.width;
      const fitHeight = (window.innerHeight * VIEWPORT_HEIGHT_SHARE) / largest.height;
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
