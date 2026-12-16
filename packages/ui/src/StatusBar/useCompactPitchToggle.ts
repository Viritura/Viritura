import { useLayoutEffect, useRef, useState } from "react";

export function useCompactPitchToggle(vertical: boolean) {
  const ref = useRef<HTMLSpanElement>(null);
  const expandedRef = useRef<HTMLSpanElement>(null);
  const [compact, setCompact] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;
    const expanded = expandedRef.current;
    const bar = element?.closest<HTMLElement>("[role='status']");
    const content = element?.closest<HTMLElement>("[data-workspace-status-content]") ?? bar;
    const host =
      element?.closest<HTMLElement>("[data-activity-status-slot]") ??
      element?.closest<HTMLElement>("[data-navbar-bar-slot]") ??
      element?.closest<HTMLElement>("[data-workspace-bar-rail]") ??
      bar?.parentElement;
    if (!element || !expanded || !content || !host) return;

    const axis = vertical ? "height" : "width";
    let otherBar = host.querySelector<HTMLElement>("[data-workspace-transport-zone]");
    const measure = () => {
      const style = getComputedStyle(host);
      const available = vertical
        ? host.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
        : host.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      if (available <= 0) return;
      const contentLength = Math.max(
        content.getBoundingClientRect()[axis],
        vertical ? content.scrollHeight : content.scrollWidth,
      );
      // Measure the full pill even while it is hidden, so shrinking cannot cause
      // repeated expansion/collapse at the same host size.
      const fullLength = contentLength + expanded.getBoundingClientRect()[axis] - element.getBoundingClientRect()[axis];
      const otherLength = otherBar
        ? otherBar.getBoundingClientRect()[axis] + (parseFloat(vertical ? style.rowGap : style.columnGap) || 0)
        : 0;
      setCompact(fullLength > available - otherLength + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const target of new Set([host, content, element, expanded])) observer.observe(target);
    if (otherBar) observer.observe(otherBar);
    const mutations = new MutationObserver(() => {
      const next = host.querySelector<HTMLElement>("[data-workspace-transport-zone]");
      if (next === otherBar) return;
      if (otherBar) observer.unobserve(otherBar);
      if (next) observer.observe(next);
      otherBar = next;
      measure();
    });
    mutations.observe(host, { childList: true });
    return () => {
      observer.disconnect();
      mutations.disconnect();
    };
  }, [vertical]);

  return { ref, expandedRef, compact };
}
