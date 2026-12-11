import type { SpatialPosition } from "../SpatialNode";

export const SPEED_OF_SOUND_METERS_PER_SECOND = 343;
/** Default ear and instrument height above the floor for a seated player or listener. */
export const DEFAULT_ROOM_HEIGHT_METERS = 1.2;

export type RoomWall = "xMin" | "xMax" | "yMin" | "yMax";
/** Floor reflections are deliberately omitted; see the browser room acoustics plan. */
export type RoomSurface = RoomWall | "ceiling";

/** A plan position with an optional height above the floor. */
export interface RoomPosition extends SpatialPosition {
  /** Height above the floor in meters. Defaults to {@link DEFAULT_ROOM_HEIGHT_METERS}. */
  z?: number;
}

interface RoomPoint {
  x: number;
  y: number;
  z: number;
}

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

export interface RoomCeiling {
  heightMeters: number;
  absorption: WallAbsorption;
}

export interface RectangularRoom {
  bounds: RoomBounds;
  absorption: Record<RoomWall, WallAbsorption>;
  /** Without a ceiling the room is an open-topped plan with wall reflections only. */
  ceiling?: RoomCeiling;
}

export interface DirectPath {
  distanceMeters: number;
  /** Azimuth from +Y, positive toward +X, in radians. */
  azimuthRadians: number;
}

export interface FirstOrderReflectionPath {
  surface: RoomSurface;
  imageSource: RoomPoint;
  distanceMeters: number;
  delaySeconds: number;
  /** Azimuth from +Y, positive toward +X, in radians. */
  azimuthRadians: number;
  /** Frequency-band amplitude gain, including 1/r spreading relative to 1 m. */
  amplitudeGain: WallAbsorption;
}

const WALLS: readonly RoomWall[] = ["xMin", "xMax", "yMin", "yMax"];
const MIN_SPREADING_DISTANCE_METERS = 1;

function validateAbsorption(absorption: WallAbsorption | undefined, name: string): void {
  if (!absorption || ![absorption.low, absorption.mid, absorption.high].every(Number.isFinite)) {
    throw new RangeError(`Room ${name} must define finite low, mid, and high absorption.`);
  }
  if ([absorption.low, absorption.mid, absorption.high].some((value) => value < 0 || value > 1)) {
    throw new RangeError(`Room ${name} absorption must be between 0 and 1.`);
  }
}

function validateRoom(room: RectangularRoom): void {
  const { xMin, xMax, yMin, yMax } = room.bounds;
  if (![xMin, xMax, yMin, yMax].every(Number.isFinite) || xMin >= xMax || yMin >= yMax) {
    throw new RangeError("Room bounds must be finite and have positive width and height.");
  }
  for (const wall of WALLS) validateAbsorption(room.absorption[wall], `wall ${wall}`);
  if (room.ceiling) {
    if (!Number.isFinite(room.ceiling.heightMeters) || room.ceiling.heightMeters <= 0) {
      throw new RangeError("Room ceiling height must be finite and greater than zero.");
    }
    validateAbsorption(room.ceiling.absorption, "ceiling");
  }
}

function resolvePosition(position: RoomPosition, name: string, room: RectangularRoom): RoomPoint {
  const z = position.z ?? DEFAULT_ROOM_HEIGHT_METERS;
  if (![position.x, position.y, z].every(Number.isFinite)) throw new RangeError(`${name} position must be finite.`);
  const { bounds, ceiling } = room;
  if (position.x < bounds.xMin || position.x > bounds.xMax || position.y < bounds.yMin || position.y > bounds.yMax) {
    throw new RangeError(`${name} position must be inside the room bounds.`);
  }
  if (z < 0 || (ceiling && z > ceiling.heightMeters)) {
    throw new RangeError(`${name} height must be between the floor and the ceiling.`);
  }
  return { x: position.x, y: position.y, z };
}

function mirrorSource(surface: RoomSurface, source: RoomPoint, room: RectangularRoom): RoomPoint {
  const { bounds } = room;
  switch (surface) {
    case "xMin":
      return { ...source, x: 2 * bounds.xMin - source.x };
    case "xMax":
      return { ...source, x: 2 * bounds.xMax - source.x };
    case "yMin":
      return { ...source, y: 2 * bounds.yMin - source.y };
    case "yMax":
      return { ...source, y: 2 * bounds.yMax - source.y };
    case "ceiling":
      return { ...source, z: 2 * room.ceiling!.heightMeters - source.z };
  }
}

function distance(from: RoomPoint, to: RoomPoint): number {
  return Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
}

/** Stereo placement uses the horizontal arrival direction; height only changes path length. */
function azimuth(from: RoomPoint, to: RoomPoint): number {
  return Math.atan2(to.x - from.x, to.y - from.y);
}

/** Direct path between source and listener, including any height difference. */
export function directPath(room: RectangularRoom, source: RoomPosition, listener: RoomPosition): DirectPath {
  validateRoom(room);
  const sourcePoint = resolvePosition(source, "Source", room);
  const listenerPoint = resolvePosition(listener, "Listener", room);
  return { distanceMeters: distance(sourcePoint, listenerPoint), azimuthRadians: azimuth(listenerPoint, sourcePoint) };
}

/**
 * Calculate the first-order image-source paths for a rectangular room: four
 * walls, plus the ceiling when the room defines one. The delay is relative to
 * the direct arrival, so authored note onsets remain aligned while reflections
 * arrive after their additional path length.
 */
export function firstOrderReflectionPaths(
  room: RectangularRoom,
  source: RoomPosition,
  listener: RoomPosition,
  speedOfSound = SPEED_OF_SOUND_METERS_PER_SECOND,
): FirstOrderReflectionPath[] {
  validateRoom(room);
  const sourcePoint = resolvePosition(source, "Source", room);
  const listenerPoint = resolvePosition(listener, "Listener", room);
  if (!Number.isFinite(speedOfSound) || speedOfSound <= 0) {
    throw new RangeError("Speed of sound must be finite and greater than zero.");
  }

  const directDistance = distance(sourcePoint, listenerPoint);
  const surfaces: RoomSurface[] = room.ceiling ? [...WALLS, "ceiling"] : [...WALLS];
  return surfaces.map((surface) => {
    const imageSource = mirrorSource(surface, sourcePoint, room);
    const pathDistance = distance(listenerPoint, imageSource);
    const spreadingGain = 1 / Math.max(pathDistance, MIN_SPREADING_DISTANCE_METERS);
    const absorption = surface === "ceiling" ? room.ceiling!.absorption : room.absorption[surface];
    const amplitudeGain = {
      low: Math.sqrt(1 - absorption.low) * spreadingGain,
      mid: Math.sqrt(1 - absorption.mid) * spreadingGain,
      high: Math.sqrt(1 - absorption.high) * spreadingGain,
    };
    return {
      surface,
      imageSource,
      distanceMeters: pathDistance,
      delaySeconds: Math.max(0, (pathDistance - directDistance) / speedOfSound),
      azimuthRadians: azimuth(listenerPoint, imageSource),
      amplitudeGain,
    };
  });
}
