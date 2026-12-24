import { expect, it } from "vitest";
import type { IssueMarker } from "../../../scorelint";
import { placementAt, type MarkerPlacement } from "../scorelintMarkers";

const placement = (key: string, area: MarkerPlacement["area"]): MarkerPlacement => ({
  key,
  x: area.x,
  y: area.y,
  area,
  markers: [] as IssueMarker[],
});

it("reveals the most specific highlight under the pointer, including the room above it for its marker", () => {
  const bar = placement("bar", { x: 0, y: 100, width: 200, height: 40 });
  const note = placement("note", { x: 50, y: 110, width: 10, height: 10 });
  const placements = [bar, note];
  expect(placementAt(placements, { x: 55, y: 115 }, 20)?.key).toBe("note");
  expect(placementAt(placements, { x: 150, y: 120 }, 20)?.key).toBe("bar");
  // Moving up from the note toward its marker keeps the note's marker.
  expect(placementAt(placements, { x: 55, y: 95 }, 20)?.key).toBe("note");
  expect(placementAt(placements, { x: 150, y: 70 }, 20)).toBeUndefined();
});
