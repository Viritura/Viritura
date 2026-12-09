import { useEffect, useRef, useState } from "react";
import { Button, Dialog, DialogBody, DialogHeader, Slider } from "@viritura/ui";
import type { SpatialPosition } from "@viritura/audio";
import { playRoomDemo, ROOM_BOUNDS } from "./preview";
import styles from "./roomDemo.module.css";

export function RoomDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        Room demo
      </Button>
      {open && <RoomDemoDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function RoomDemoDialog({ onClose }: { onClose: () => void }) {
  const [source, setSource] = useState<SpatialPosition>({ x: 2, y: 4 });
  const [listener, setListener] = useState<SpatialPosition>({ x: 5, y: 4 });
  const [error, setError] = useState<string>();
  const context = useRef<AudioContext | null>(null);
  const active = useRef<AudioBufferSourceNode | null>(null);
  const audition = useRef(0);

  useEffect(
    () => () => {
      audition.current++;
      const ctx = context.current;
      context.current = null;
      if (ctx && ctx.state !== "closed") {
        void ctx.close().catch((cause: unknown) => console.warn("Could not close room demo audio", cause));
      }
    },
    [],
  );

  async function listen(reflections: boolean) {
    const request = ++audition.current;
    setError(undefined);
    try {
      const ctx = (context.current ??= new AudioContext());
      if (ctx.state !== "running") await ctx.resume();
      if (request !== audition.current) return;
      active.current?.stop();
      active.current = playRoomDemo(ctx, source, listener, reflections);
    } catch (cause) {
      if (request !== audition.current) return;
      setError(cause instanceof Error ? cause.message : "Browser audio could not start.");
    }
  }

  return (
    <Dialog open onClose={onClose}>
      <DialogHeader title="Room acoustics demo" onClose={onClose} />
      <DialogBody>
        <p>
          Move the source or listener, then play the same plucked phrase with and without wall reflections. Try
          headphones. At the starting positions, the direct sound is on the left. With reflections enabled, wall bounces
          also reach the right. The score and its playback settings are unchanged.
        </p>
        <svg
          className={styles.room}
          viewBox="0 0 100 80"
          role="img"
          aria-label="Source and listener in a 10 by 8 meter room"
        >
          <circle className={styles.source} cx={source.x * 10} cy={80 - source.y * 10} r="2" />
          <circle className={styles.listener} cx={listener.x * 10} cy={80 - listener.y * 10} r="2" />
        </svg>
        <div className={styles.controls}>
          <PositionControls label="Source" position={source} onChange={setSource} />
          <PositionControls label="Listener" position={listener} onChange={setListener} />
        </div>
        <div className={styles.controls}>
          <Button onClick={() => void listen(false)}>Direct only</Button>
          <Button onClick={() => void listen(true)}>With wall reflections</Button>
        </div>
        {error && <p role="alert">{error}</p>}
      </DialogBody>
    </Dialog>
  );
}

function PositionControls({
  label,
  position,
  onChange,
}: {
  label: string;
  position: SpatialPosition;
  onChange: (position: SpatialPosition) => void;
}) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <label className={styles.axis}>
        {label} left/right: {position.x} m
        <Slider
          ariaLabel={`${label} left/right`}
          min={ROOM_BOUNDS.xMin + 0.5}
          max={ROOM_BOUNDS.xMax - 0.5}
          step={0.5}
          value={position.x}
          onChange={(x) => onChange({ ...position, x })}
        />
      </label>
      <label className={styles.axis}>
        {label} depth: {position.y} m
        <Slider
          ariaLabel={`${label} depth`}
          min={ROOM_BOUNDS.yMin + 0.5}
          max={ROOM_BOUNDS.yMax - 0.5}
          step={0.5}
          value={position.y}
          onChange={(y) => onChange({ ...position, y })}
        />
      </label>
    </fieldset>
  );
}
