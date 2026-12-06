import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useStableIdSet } from "../useStableIdSet";

describe("useStableIdSet", () => {
  it("keeps the previous identity when a publication re-derives equal ids", () => {
    const first = new Set(["a", "b"]);
    const { result, rerender } = renderHook(({ ids }) => useStableIdSet(ids), { initialProps: { ids: first } });
    rerender({ ids: new Set(["b", "a"]) });
    expect(result.current).toBe(first);

    const changed = new Set(["a", "c"]);
    rerender({ ids: changed });
    expect(result.current).toBe(changed);
    rerender({ ids: new Set(["a", "c"]) });
    expect(result.current).toBe(changed);
  });
});
