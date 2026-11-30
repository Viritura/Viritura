import { Button } from "@viritura/ui";
import { DEMO_VIDEO_SOURCES } from "./demoSources";
import { useVideoSyncActions } from "./videoSyncStore";

/** One "Try demo clip" button per bundled demo source. */
export function DemoClipButtons() {
  const actions = useVideoSyncActions();
  return (
    <>
      {DEMO_VIDEO_SOURCES.map((source) => (
        <Button
          key={source.id}
          variant="ghost"
          size="sm"
          label="Try demo clip"
          tooltip={`${source.title} — ${source.description}`}
          onClick={() => void actions.attachDemo(source)}
        />
      ))}
    </>
  );
}
