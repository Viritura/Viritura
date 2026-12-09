import { describe, expect, it } from "vitest";
import { firstOrderReflectionPaths, SPEED_OF_SOUND_METERS_PER_SECOND, type RectangularRoom } from "./imageSourcePaths";

const room: RectangularRoom = {
  bounds: { xMin: 0, xMax: 10, yMin: 0, yMax: 8 },
  absorption: {
    xMin: { low: 0.19, mid: 0.36, high: 0.64 },
    xMax: { low: 0.19, mid: 0.36, high: 0.64 },
    yMin: { low: 0.19, mid: 0.36, high: 0.64 },
    yMax: { low: 0.19, mid: 0.36, high: 0.64 },
  },
};

describe("first-order room reflection paths", () => {
  it("calculates image-source distances, relative delays and arrivals", () => {
    const paths = firstOrderReflectionPaths(room, { x: 2, y: 3 }, { x: 4, y: 2 });
    expect(paths.map(({ wall }) => wall)).toEqual(["xMin", "xMax", "yMin", "yMax"]);
    for (const [index, distance] of [Math.sqrt(37), Math.sqrt(197), Math.sqrt(29), Math.sqrt(125)].entries()) {
      expect(paths[index]!.distanceMeters).toBeCloseTo(distance);
    }
    expect(paths[0]!.imageSource).toEqual({ x: -2, y: 3 });
    expect(paths[0]!.delaySeconds).toBeCloseTo((Math.sqrt(37) - Math.sqrt(5)) / SPEED_OF_SOUND_METERS_PER_SECOND);
    expect(paths[0]!.azimuthRadians).toBeCloseTo(Math.atan2(-6, 1));
  });

  it("reduces each reflected band when the wall absorbs more energy", () => {
    const lessAbsorptive = firstOrderReflectionPaths(room, { x: 2, y: 3 }, { x: 4, y: 2 })[0]!;
    const moreAbsorptiveRoom: RectangularRoom = {
      ...room,
      absorption: { ...room.absorption, xMin: { low: 0.64, mid: 0.81, high: 0.96 } },
    };
    const moreAbsorptive = firstOrderReflectionPaths(moreAbsorptiveRoom, { x: 2, y: 3 }, { x: 4, y: 2 })[0]!;
    expect(moreAbsorptive.amplitudeGain.low).toBeLessThan(lessAbsorptive.amplitudeGain.low);
    expect(moreAbsorptive.amplitudeGain.mid).toBeLessThan(lessAbsorptive.amplitudeGain.mid);
    expect(moreAbsorptive.amplitudeGain.high).toBeLessThan(lessAbsorptive.amplitudeGain.high);
  });

  it("swaps left and right reflection paths for mirrored source and listener positions", () => {
    const original = firstOrderReflectionPaths(room, { x: 2, y: 3 }, { x: 4, y: 2 });
    const mirrored = firstOrderReflectionPaths(room, { x: 8, y: 3 }, { x: 6, y: 2 });
    expect(mirrored[0]!.distanceMeters).toBeCloseTo(original[1]!.distanceMeters);
    expect(mirrored[1]!.distanceMeters).toBeCloseTo(original[0]!.distanceMeters);
    expect(mirrored[0]!.amplitudeGain).toEqual(original[1]!.amplitudeGain);
    expect(mirrored[1]!.amplitudeGain).toEqual(original[0]!.amplitudeGain);
    expect(mirrored[0]!.azimuthRadians).toBeCloseTo(-original[1]!.azimuthRadians);
  });

  it("keeps coincident positions finite and permits positions on room boundaries", () => {
    const paths = firstOrderReflectionPaths(room, { x: 5, y: 4 }, { x: 5, y: 4 });
    expect(paths.every((path) => path.distanceMeters > 0 && Number.isFinite(path.delaySeconds))).toBe(true);
    expect(paths.every((path) => Object.values(path.amplitudeGain).every(Number.isFinite))).toBe(true);
    expect(firstOrderReflectionPaths(room, { x: 0, y: 0 }, { x: 0, y: 0 })).toHaveLength(4);
  });

  it("rejects out-of-room positions and invalid wall absorption", () => {
    expect(() => firstOrderReflectionPaths(room, { x: -0.01, y: 3 }, { x: 4, y: 2 })).toThrow(
      "Source position must be inside the room bounds",
    );
    const invalidRoom: RectangularRoom = {
      ...room,
      absorption: { ...room.absorption, yMax: { low: 0, mid: 1.1, high: 0 } },
    };
    expect(() => firstOrderReflectionPaths(invalidRoom, { x: 2, y: 3 }, { x: 4, y: 2 })).toThrow(
      "absorption must be between 0 and 1",
    );
  });
});
