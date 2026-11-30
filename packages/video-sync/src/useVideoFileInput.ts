import { useCallback, type ChangeEvent } from "react";
import { useVideoSyncActions } from "./videoSyncStore";

/** Change handler for a video file input that attaches the chosen file as the score's picture. */
export function useVideoFileInput(): (event: ChangeEvent<HTMLInputElement>) => void {
  const actions = useVideoSyncActions();
  return useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.currentTarget.files?.[0];
      // Clear the input so re-picking the same file still fires a change event
      // (the relink case: same name, possibly a new cut).
      event.currentTarget.value = "";
      if (file) void actions.attachFile(file);
    },
    [actions],
  );
}
