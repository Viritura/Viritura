import { expect, it } from "vitest";
import { buildPartDisplayMap } from "./partDisplayMap";

it("numbers all matching parts before excluding those without IDs", () => {
  const result = buildPartDisplayMap([
    { name: "Flute" },
    { id: "flute2", name: "Flute" },
    { id: "oboe", name: "Oboe" },
  ]);
  expect([...result.keys()]).toEqual(["flute2", "oboe"]);
  expect(result.get("flute2")?.displayName).toBe("Flute 2");
  expect(result.get("oboe")?.displayName).toBe("Oboe");
});
