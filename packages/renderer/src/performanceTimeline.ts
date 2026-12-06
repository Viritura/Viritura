export function markPerformance(name: string, detail?: unknown): PerformanceMark {
  performance.clearMarks(name);
  return performance.mark(name, { detail });
}

export function measurePerformance(name: string, startMark: string, endMark: string): PerformanceMeasure {
  // Measuring first throws on a missing mark before anything is cleared, so a
  // failed measurement never discards the last good one. The interval is then
  // re-recorded so only one entry per metric stays on the timeline.
  const measured = performance.measure(name, startMark, endMark);
  performance.clearMeasures(name);
  return performance.measure(name, { start: measured.startTime, duration: measured.duration });
}
