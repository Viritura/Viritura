import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { PanelScrollArea } from "../Panel/Panel";
import { itemOffsets, visibleRange } from "./virtualRange";
import styles from "./VirtualList.module.css";

export interface VirtualListProps<T> extends Omit<HTMLAttributes<HTMLDivElement>, "children" | "onScroll"> {
  items: readonly T[];
  /** Stable identity; measured heights follow the key when items are inserted or removed. */
  getKey: (item: T, index: number) => string;
  /** Height used before an item has been measured. Closer estimates mean less scrollbar drift. */
  estimateSize: (item: T, index: number) => number;
  renderItem: (item: T, index: number) => ReactNode;
  /** Extra items rendered above and below the viewport. Defaults to 6. */
  overscan?: number;
  /** Viewport height assumed before layout (or where layout is unavailable). Defaults to 600. */
  fallbackViewportHeight?: number;
  /**
   * Scrolls an item into view. Each new object is a new request, so revealing
   * the same key again still scrolls after the user has scrolled away.
   */
  reveal?: { key: string };
}

interface Viewport {
  scrollTop: number;
  height: number;
}

/**
 * Scrollable panel body that renders only the items near the viewport.
 * Items may have any height: each rendered item is measured and its
 * height replaces the estimate. When an item above the viewport changes
 * height, the scroll position is corrected so visible content stays put.
 */
export function VirtualList<T>({
  items,
  getKey,
  estimateSize,
  renderItem,
  overscan = 6,
  fallbackViewportHeight = 600,
  reveal,
  className,
  ...rest
}: VirtualListProps<T>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const observerRef = useRef<ResizeObserver | null>(null);
  const [measured, setMeasured] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [viewport, setViewport] = useState<Viewport>({ scrollTop: 0, height: 0 });

  const keys = useMemo(() => items.map((item, index) => getKey(item, index)), [items, getKey]);
  const offsets = useMemo(
    () => itemOffsets(items.map((item, index) => measured.get(keys[index]!) ?? estimateSize(item, index))),
    [items, keys, measured, estimateSize],
  );
  const offsetsRef = useRef(offsets);
  const indexByKey = useMemo(() => new Map(keys.map((key, index) => [key, index])), [keys]);
  const indexRef = useRef(indexByKey);
  useEffect(() => {
    offsetsRef.current = offsets;
    indexRef.current = indexByKey;
  }, [offsets, indexByKey]);

  const readViewport = useCallback(() => {
    const element = scrollRef.current;
    if (element) setViewport({ scrollTop: element.scrollTop, height: element.clientHeight });
  }, []);

  useEffect(() => {
    const element = scrollRef.current;
    const index = reveal && indexRef.current.get(reveal.key);
    if (!element || index === undefined) return;
    const top = offsetsRef.current[index]!;
    const bottom = offsetsRef.current[index + 1]!;
    const height = element.clientHeight || fallbackViewportHeight;
    if (top < element.scrollTop || bottom > element.scrollTop + height) {
      element.scrollTop = Math.max(0, top - (height - (bottom - top)) / 2);
      readViewport();
    }
  }, [reveal, fallbackViewportHeight, readViewport]);

  const onResize = useCallback(
    (entries: ResizeObserverEntry[]) => {
      const element = scrollRef.current;
      if (!element) return;
      const changes = new Map<string, number>();
      let anchorShift = 0;
      for (const entry of entries) {
        const target = entry.target as HTMLElement;
        const key = target.dataset.virtualKey;
        if (target === element || !target.isConnected || key === undefined) continue;
        const index = indexRef.current.get(key);
        if (index === undefined) continue;
        const height = target.getBoundingClientRect().height;
        const top = offsetsRef.current[index]!;
        const previous = offsetsRef.current[index + 1]! - top;
        if (Math.abs(height - previous) < 0.5) continue;
        changes.set(key, height);
        // Keep visible content still when an item entirely above the viewport resizes.
        if (top + previous <= element.scrollTop) anchorShift += height - previous;
      }
      if (anchorShift !== 0) element.scrollTop += anchorShift;
      if (changes.size > 0) setMeasured((current) => new Map([...current, ...changes]));
      readViewport();
    },
    [readViewport],
  );

  // Created on first use: item refs attach before effects run.
  const observer = useCallback((): ResizeObserver | null => {
    if (typeof ResizeObserver === "undefined") return null;
    observerRef.current ??= new ResizeObserver(onResize);
    return observerRef.current;
  }, [onResize]);

  useEffect(() => {
    const element = scrollRef.current;
    const instance = observer();
    if (element) instance?.observe(element);
    readViewport();
    return () => {
      instance?.disconnect();
      observerRef.current = null;
    };
  }, [observer, readViewport]);

  const observeItem = useCallback(
    (node: HTMLDivElement | null) => {
      const instance = observer();
      if (!node || !instance) return;
      instance.observe(node);
      return () => instance.unobserve(node);
    },
    [observer],
  );

  const trackStyle: CSSProperties = { height: offsets[offsets.length - 1] ?? 0 };
  const { start, end } = visibleRange(offsets, viewport.scrollTop, viewport.height || fallbackViewportHeight, overscan);
  const rendered: ReactNode[] = [];
  for (let index = start; index < end; index++) {
    const key = keys[index]!;
    const position: CSSProperties = { transform: `translateY(${offsets[index]}px)` };
    rendered.push(
      <div key={key} ref={observeItem} data-virtual-key={key} className={styles.item} style={position}>
        {renderItem(items[index]!, index)}
      </div>,
    );
  }

  return (
    <PanelScrollArea {...rest} ref={scrollRef} className={className} onScroll={readViewport}>
      <div className={styles.track} style={trackStyle}>
        {rendered}
      </div>
    </PanelScrollArea>
  );
}
