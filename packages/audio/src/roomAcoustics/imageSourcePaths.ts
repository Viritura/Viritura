import type { SpatialPosition } from "../SpatialNode";

export const SPEED_OF_SOUND_METERS_PER_SECOND = 343;

export type RoomWall = "xMin" | "xMax" | "yMin" | "yMax";

export interface RoomBounds {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export interface WallAbsorption {
  low: number;
  mid: number;
  high: number;
}

export interface RectangularRoom {
  bounds: RoomBounds;
  absorption: Record<RoomWall, WallAbsorption>;
}

export interface FirstOrderReflectionPath {
  wall: RoomWall;
  imageSource: SpatialPosition;
  distanceMeters: number;
  delaySeconds: number;
  /** Azimuth from +Y, positive toward +X, in radians. */
  azimuthRadians: number;
  /** Frequency-band amplitude gain, including 1/r spreading relative to 1 m. */
  amplitudeGain: WallAbsorption;
}

const WALLS: readonly RoomWall[] = ["xMin", "xMax", "yMin", "yMax"];
const MIN_SPREADING_DISTANCE_METERS = 1;

function isFinitePosition(position: SpatialPosition): boolean {
  return Number.isFinite(position.x) && Number.isFinite(position.y);
}

function validateRoom(room: RectangularRoom): void {
  const { xMin, xMax, yMin, yMax } = room.bounds;
  if (![xMin, xMax, yMin, yMax].every(Number.isFinite) || xMin >= xMax || yMin >= yMax) {
    throw new RangeError("Room bounds must be finite and have positive width and height.");
  }
  for (const wall of WALLS) {
    const absorption = room.absorption[wall];
    if (!absorption || ![absorption.low, absorption.mid, absorption.high].every(Number.isFinite)) {
      throw new RangeError(`Room wall ${wall} must define finite low, mid, and high absorption.`);
    }
    if ([absorption.low, absorption.mid, absorption.high].some((value) => value < 0 || value > 1)) {
      throw new RangeError(`Room wall ${wall} absorption must be between 0 and 1.`);
    }
  }
}

function validatePosition(position: SpatialPosition, name: string, bounds: RoomBounds): void {
  if (!isFinitePosition(position)) throw new RangeError(`${name} position must be finite.`);
  if (position.x < bounds.xMin || position.x > bounds.xMax || position.y < bounds.yMin || position.y > bounds.yMax) {
    throw new RangeError(`${name} position must be inside the room bounds.`);
  }
}

function mirrorSource(wall: RoomWall, source: SpatialPosition, bounds: RoomBounds): SpatialPosition {
  switch (wall) {
    case "xMin":
      return { x: 2 * bounds.xMin - source.x, y: source.y };
    case "xMax":
      return { x: 2 * bounds.xMax - source.x, y: source.y };
    case "yMin":
      return { x: source.x, y: 2 * bounds.yMin - source.y };
    case "yMax":
      return { x: source.x, y: 2 * bounds.yMax - source.y };
  }
}

function distance(from: SpatialPosition, to: SpatialPosition): number {
  return Math.hypot(to.x - from.x, to.y - from.y);
}

/**
 * Calculate the four first-order image-source paths for a rectangular room.
 * The delay is relative to the direct arrival, so authored note onsets remain
 * aligned while reflections arrive after their additional path length.
 */
export function firstOrderReflectionPaths(
  room: RectangularRoom,
  source: SpatialPosition,
  listener: SpatialPosition,
  speedOfSound = SPEED_OF_SOUND_METERS_PER_SECOND,
): FirstOrderReflectionPath[] {
  validateRoom(room);
  validatePosition(source, "Source", room.bounds);
  validatePosition(listener, "Listener", room.bounds);
  if (!Number.isFinite(speedOfSound) || speedOfSound <= 0) {
    throw new RangeError("Speed of sound must be finite and greater than zero.");
  }

  const directDistance = distance(source, listener);
  return WALLS.map((wall) => {
    const imageSource = mirrorSource(wall, source, room.bounds);
    const pathDistance = distance(listener, imageSource);
    const spreadingGain = 1 / Math.max(pathDistance, MIN_SPREADING_DISTANCE_METERS);
    const absorption = room.absorption[wall];
    const amplitudeGain = {
      low: Math.sqrt(1 - absorption.low) * spreadingGain,
      mid: Math.sqrt(1 - absorption.mid) * spreadingGain,
      high: Math.sqrt(1 - absorption.high) * spreadingGain,
    };
    return {
      wall,
      imageSource,
      distanceMeters: pathDistance,
      delaySeconds: Math.max(0, (pathDistance - directDistance) / speedOfSound),
      azimuthRadians: Math.atan2(imageSource.x - listener.x, imageSource.y - listener.y),
      amplitudeGain,
    };
  });
}
