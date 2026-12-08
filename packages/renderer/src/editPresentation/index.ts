import { trackDeferredWork } from "./deferredWork";

export { trackDeferredWork } from "./deferredWork";

const pendingEdits = new Set<symbol>();
const waiting = new Set<() => void>();

/** Hold background score work from edit dispatch through the presented frame. */
export function beginEditPresentation(): () => void {
  const edit = Symbol();
  pendingEdits.add(edit);
  return () => {
    if (!pendingEdits.delete(edit) || pendingEdits.size > 0) return;
    const callbacks = [...waiting];
    waiting.clear();
    for (const callback of callbacks) callback();
  };
}

/** The returned function cancels the wait, not the callback's subsequent work. */
export function whenEditsPresented(callback: () => void): () => void {
  if (pendingEdits.size === 0) callback();
  else waiting.add(callback);
  return () => {
    waiting.delete(callback);
  };
}

/**
 * Run optional warm-up work once pending edits are presented and the main
 * thread is idle. Idle periods also occur while a layout worker computes an
 * edit, so presentation is re-checked when the idle callback fires.
 */
export function whenPresentedAndIdle(callback: () => void): () => void {
  const work = trackDeferredWork("idle-warmup");
  let cancelled = false;
  let cancelWait = whenEditsPresented(() => {
    const run = () => {
      if (!cancelled) cancelWait = whenEditsPresented(() => work.run(callback));
    };
    if (typeof requestIdleCallback === "function") requestIdleCallback(run);
    else setTimeout(run, 0);
  });
  return () => {
    cancelled = true;
    cancelWait();
    work.cancel();
  };
}

/** Upper bound on waiting for a frame; browsers may throttle or skip rAF. */
const FRAME_TIMEOUT_MS = 100;

function postTask(callback: () => void): void {
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    channel.port1.close();
    channel.port2.close();
    callback();
  };
  channel.port2.postMessage(null);
}

/**
 * A task posted from rAF runs after that frame's rendering opportunity.
 * Hidden documents get no frames, and occluded windows may stall rAF, so the
 * callback never depends on a frame alone: it runs at once when hidden or when
 * the environment has no frames (Node, workers), and otherwise after the frame
 * or a short timeout, whichever comes first.
 */
export function afterNextPaint(callback: () => void): void {
  if (
    typeof requestAnimationFrame !== "function" ||
    (typeof document !== "undefined" && document.visibilityState === "hidden")
  ) {
    postTask(callback);
    return;
  }
  let done = false;
  const runOnce = () => {
    if (done) return;
    done = true;
    clearTimeout(timeout);
    callback();
  };
  const timeout = setTimeout(runOnce, FRAME_TIMEOUT_MS);
  requestAnimationFrame(() => postTask(runOnce));
}
