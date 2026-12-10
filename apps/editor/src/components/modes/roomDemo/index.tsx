import { useEffect, useRef, useState } from "react";
import { Button, Dialog, DialogBody, DialogHeader, Select, Slider } from "@viritura/ui";
import type { RoomPosition } from "@viritura/audio";
import {
  clampToRoom,
  HALL_PRESETS,
  playBuffer,
  renderRoomDemo,
  ROOM_MARGIN_METERS,
  type RoomDemoMode,
  type RoomSize,
} from "./preview";
import styles from "./roomDemo.module.css";

type Position = Required<RoomPosition>;

const MODES: { mode: RoomDemoMode; label: string }[] = [
  { mode: "direct", label: "Direct only" },
  { mode: "early", label: "Walls and ceiling" },
  { mode: "hall", label: "Full hall" },
];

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
  const [size, setSize] = useState<RoomSize>({ width: 20, depth: 30, height: 15 });
  const [source, setSource] = useState<Position>({ x: 6, y: 10, z: 1.2 });
  const [listener, setListener] = useState<Position>({ x: 10, y: 10, z: 1.2 });
  const [hallId, setHallId] = useState(HALL_PRESETS[0]!.id);
  const [busy, setBusy] = useState<RoomDemoMode>();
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

  function resize(next: RoomSize) {
    const reposition = (position: Position) =>
      clampToRoom(
        {
          ...position,
          x: position.x + (next.width - size.width) / 2,
          y: position.y + (next.depth - size.depth) / 2,
        },
        next,
      );
    setSize(next);
    setSource(reposition);
    setListener(reposition);
  }

  async function listen(mode: RoomDemoMode) {
    const request = ++audition.current;
    setError(undefined);
    setBusy(mode);
    try {
      const ctx = (context.current ??= new AudioContext());
      if (ctx.state !== "running") await ctx.resume();
      const buffer = await renderRoomDemo(ctx, mode, size, source, listener, hallId);
      if (request !== audition.current) return;
      active.current?.stop();
      active.current = playBuffer(ctx, buffer);
    } catch (cause) {
      if (request !== audition.current) return;
      setError(cause instanceof Error ? cause.message : "Browser audio could not start.");
    } finally {
      if (request === audition.current) setBusy(undefined);
    }
  }

  const marker = Math.max(size.width, size.depth) / 50;
  return (
    <Dialog open onClose={onClose}>
      <DialogHeader title="Room acoustics demo" onClose={onClose} />
      <DialogBody>
        <p>
          Shape the room, place the source and listener, then compare the same plucked phrase three ways. Try
          headphones. <strong>Walls and ceiling</strong> adds one bounce from each wall and the ceiling.{" "}
          <strong>Full hall</strong> also adds the selected hall recording&apos;s late reverb, at the same level for
          every position, so distant sources sound farther away without disappearing. The floor is not modeled. The
          score and its playback settings are unchanged. Resizing moves opposite walls equally around the source and
          listener; heights stay relative to the floor. Shrinking keeps positions at least half a meter from surfaces.
        </p>
        <svg
          className={styles.room}
          viewBox={`0 0 ${size.width} ${size.depth}`}
          role="img"
          aria-label={`Source and listener in a ${size.width} by ${size.depth} by ${size.height} meter room`}
        >
          <rect className={styles.walls} width={size.width} height={size.depth} />
          <circle className={styles.source} cx={source.x} cy={size.depth - source.y} r={marker} />
          <circle className={styles.listener} cx={listener.x} cy={size.depth - listener.y} r={marker} />
        </svg>
        <div className={styles.controls}>
          <fieldset>
            <legend>Room</legend>
            <Axis
              label="Room width"
              value={size.width}
              min={4}
              max={60}
              step={1}
              onChange={(width) => resize({ ...size, width })}
            />
            <Axis
              label="Room depth"
              value={size.depth}
              min={4}
              max={80}
              step={1}
              onChange={(depth) => resize({ ...size, depth })}
            />
            <Axis
              label="Room height"
              value={size.height}
              min={3}
              max={30}
              step={0.5}
              onChange={(height) => resize({ ...size, height })}
            />
          </fieldset>
          <PositionControls label="Source" position={source} size={size} onChange={setSource} />
          <PositionControls label="Listener" position={listener} size={size} onChange={setListener} />
        </div>
        <label className={styles.axis}>
          Hall reverb
          <Select
            aria-label="Hall reverb"
            value={hallId}
            onValueChange={setHallId}
            options={HALL_PRESETS.map((preset) => ({ value: preset.id, label: preset.name }))}
          />
        </label>
        <div className={styles.controls}>
          {MODES.map(({ mode, label }) => (
            <Button key={mode} aria-busy={busy === mode} onClick={() => void listen(mode)}>
              {label}
            </Button>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
      </DialogBody>
    </Dialog>
  );
}

function Axis({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className={styles.axis}>
      {label}: {value} m
      <Slider ariaLabel={label} min={min} max={max} step={step} value={value} onChange={onChange} />
    </label>
  );
}

function PositionControls({
  label,
  position,
  size,
  onChange,
}: {
  label: string;
  position: Position;
  size: RoomSize;
  onChange: (position: Position) => void;
}) {
  const min = ROOM_MARGIN_METERS;
  return (
    <fieldset>
      <legend>{label}</legend>
      <Axis
        label={`${label} left/right`}
        value={position.x}
        min={min}
        max={size.width - min}
        step={0.5}
        onChange={(x) => onChange({ ...position, x })}
      />
      <Axis
        label={`${label} depth`}
        value={position.y}
        min={min}
        max={size.depth - min}
        step={0.5}
        onChange={(y) => onChange({ ...position, y })}
      />
      <Axis
        label={`${label} height`}
        value={position.z}
        min={min}
        max={size.height - min}
        step={0.1}
        onChange={(z) => onChange({ ...position, z })}
      />
    </fieldset>
  );
}
