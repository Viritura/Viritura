import { describe, expect, it } from "vitest";
import { base64ToBytes, bytesToBase64 } from ".";

describe("base64 byte encoding", () => {
  it("round-trips binary data across chunk boundaries", () => {
    const bytes = Uint8Array.from({ length: 0x8001 }, (_, index) => index % 256);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });

  it("rejects malformed base64", () => {
    expect(() => base64ToBytes("not base64!")).toThrow();
  });
});
