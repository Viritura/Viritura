import { markPerformance, measurePerformance } from "../performanceTimeline";

const pending = new Set<symbol>();

export interface DeferredWork {
  run(callback: () => void): void;
  cancel(): void;
}

/** Track queued work as well as execution, so debounce/idle waits cannot look idle. */
export function trackDeferredWork(stage: string): DeferredWork {
  const job = Symbol(stage);
  pending.add(job);
  const report = () => markPerformance("viritura:deferred-work", { pending: pending.size });
  report();
  const cancel = () => {
    if (pending.delete(job)) report();
  };
  return {
    cancel,
    run(callback) {
      if (!pending.has(job)) return;
      const prefix = `viritura:deferred-${stage}`;
      markPerformance(`${prefix}-start`);
      try {
        callback();
      } finally {
        markPerformance(`${prefix}-end`);
        measurePerformance(prefix, `${prefix}-start`, `${prefix}-end`);
        cancel();
      }
    },
  };
}
