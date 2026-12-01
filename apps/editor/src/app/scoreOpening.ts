import { useCallback, useRef } from "react";
import { beginBackgroundTask, endBackgroundTask, hasBlockingBackgroundTask } from "../store/backgroundTaskStore";
import { useOnboardingStore } from "../store/onboardingStore";

export function waitForScoreLoadingPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

let openingPending = false;

export function useStartCenterPicker() {
  const pickerPending = useRef(false);
  return useCallback(async (pick: () => Promise<boolean>) => {
    if (pickerPending.current || openingPending || hasBlockingBackgroundTask()) return;
    pickerPending.current = true;
    const { startCenterOpen, startCenterView } = useOnboardingStore.getState();
    useOnboardingStore.getState().setStartCenterOpen(false);
    let opened = false;
    try {
      opened = await pick();
    } finally {
      pickerPending.current = false;
      if (!opened && startCenterOpen) useOnboardingStore.setState({ startCenterOpen: true, startCenterView });
    }
  }, []);
}

export async function runScoreOpening(
  label: string,
  open: () => Promise<boolean>,
  showCanvasLoading = true,
): Promise<boolean> {
  if (openingPending || hasBlockingBackgroundTask()) return false;
  openingPending = true;
  const { startCenterOpen, startCenterView } = useOnboardingStore.getState();
  const task = showCanvasLoading ? beginBackgroundTask(label, true) : undefined;
  useOnboardingStore.getState().setStartCenterOpen(false);
  let opened = false;
  try {
    // Start immediately so permission requests retain the click's user activation.
    opened = await open();
    // Let the canvas register its layout task before retiring the opening task.
    if (opened) await waitForScoreLoadingPaint();
    return opened;
  } finally {
    if (task) endBackgroundTask(task);
    openingPending = false;
    if (!opened && startCenterOpen) {
      useOnboardingStore.setState({ startCenterOpen: true, startCenterView });
    }
  }
}
