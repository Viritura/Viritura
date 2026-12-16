import { useEffect, useRef } from "react";

export interface MouseTracking {
  mousePositionRef: React.RefObject<{ x: number; y: number }>;
}

/**
 * Tracks the cursor so the radial menu and other overlays can anchor near it.
 */
export function useMouseTracking(): MouseTracking {
  const mousePositionRef = useRef<{ x: number; y: number }>({
    x: typeof window !== "undefined" ? window.innerWidth / 2 : 0,
    y: typeof window !== "undefined" ? window.innerHeight / 2 : 0,
  });

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      mousePositionRef.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, []);

  return { mousePositionRef };
}
