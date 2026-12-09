import { describe, expect, it } from "vitest";
import { renderMonoFirstOrderRoom } from "./firstOrderRenderer";
import type { RectangularRoom } from "./imageSourcePaths";

const baseRoom: RectangularRoom = {
  bounds: { xMin: 0, xMax: 10, yMin: 0, yMax: 8 },
  absorption: {
    xMin: { low: 1, mid: 1, high: 1 },
    xMax: { low: 1, mid: 1, high: 1 },
    yMin: { low: 1, mid: 1, high: 1 },
    yMax: { low: 1, mid: 1, high: 1 },
  },
};

function energy(buffer: Float32Array): number {
  return buffer.reduce((sum, sample) => sum + sample * sample, 0);
}

describe("mono first-order room renderer", () => {
  it("keeps the dry direct signal hard-left when all walls absorb reflections", () => {
    const impulse = new Float32Array([1]);
    const rendered = renderMonoFirstOrderRoom(impulse, 48_000, baseRoom, { x: 1, y: 4 }, { x: 5, y: 4 });

    expect(rendered.left[0]).toBeCloseTo(0.25);
    expect(rendered.right[0]).toBe(0);
    expect(energy(rendered.right)).toBe(0);
  });

  it("creates a delayed opposite-channel return from a reflective wall", () => {
    const room: RectangularRoom = {
      ...baseRoom,
      absorption: { ...baseRoom.absorption, xMax: { low: 0, mid: 0, high: 0 } },
    };
    const source = { x: 1, y: 4 };
    const listener = { x: 5, y: 4 };
    const impulse = new Float32Array([1]);
    const rendered = renderMonoFirstOrderRoom(impulse, 48_000, room, source, listener);
    const reflectedDistance = 19 - listener.x;
    const expectedDelaySamples = ((reflectedDistance - (listener.x - source.x)) / 343) * 48_000;
    const firstPossibleReturn = Math.floor(expectedDelaySamples);

    expect(rendered.right[0]).toBe(0);
    expect(energy(rendered.right.subarray(0, firstPossibleReturn))).toBe(0);
    expect(energy(rendered.right.subarray(firstPossibleReturn))).toBeGreaterThan(0);
  });

  it("uses height for direct and ceiling path lengths without changing their azimuth", () => {
    const room: RectangularRoom = {
      ...baseRoom,
      ceiling: { heightMeters: 6, absorption: { low: 0, mid: 0, high: 0 } },
    };
    const sampleRate = 48_000;
    const rendered = renderMonoFirstOrderRoom(
      new Float32Array([1]),
      sampleRate,
      room,
      { x: 1, y: 4, z: 1 },
      { x: 5, y: 4, z: 2 },
    );
    const directDistance = Math.hypot(4, 1);
    const ceilingDistance = Math.hypot(4, 9);
    const delay = ((ceilingDistance - directDistance) / 343) * sampleRate;
    expect(rendered.left[0]).toBeCloseTo(1 / directDistance);
    expect(rendered.left.findIndex((sample, index) => index > 0 && sample !== 0)).toBe(Math.floor(delay));
    expect(energy(rendered.right)).toBe(0);
  });

  it.each([44_100, 48_000])("keeps the reflection onset within one sample at %s Hz", (sampleRate) => {
    const room: RectangularRoom = {
      ...baseRoom,
      absorption: { ...baseRoom.absorption, xMax: { low: 0, mid: 0, high: 0 } },
    };
    const rendered = renderMonoFirstOrderRoom(new Float32Array([1]), sampleRate, room, { x: 1, y: 4 }, { x: 5, y: 4 });
    const expected = ((14 - 4) / 343) * sampleRate;
    const onset = rendered.right.findIndex((sample) => sample !== 0);
    const fraction = expected - Math.floor(expected);
    expect(onset).toBe(Math.floor(expected));
    expect(rendered.right[onset]).toBeCloseTo((1 - fraction) / 14, 6);
    expect(rendered.right[onset + 1]).toBeCloseTo(fraction / 14, 6);
  });
});
