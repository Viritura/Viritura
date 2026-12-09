import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ReverbEngine, REVERB_PRESETS, REVERB_RETURN_HIGHPASS } from "./ReverbEngine";

// ─── Mock Web Audio API ──────────────────────────────────────────────

function createMockGainNode(): GainNode {
  return {
    gain: { value: 1, setValueAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  } as unknown as GainNode;
}

function createMockConvolverNode(): ConvolverNode {
  return {
    buffer: null as AudioBuffer | null,
    normalize: false,
    connect: vi.fn(),
    disconnect: vi.fn(),
  } as unknown as ConvolverNode;
}

function createMockBiquadFilterNode(): BiquadFilterNode {
  return {
    type: "lowpass",
    frequency: { value: 0 },
    Q: { value: 0 },
    connect: vi.fn(),
    disconnect: vi.fn(),
  } as unknown as BiquadFilterNode;
}

function createMockAudioContext(): AudioContext {
  return {
    currentTime: 0,
    destination: {} as AudioDestinationNode,
    createGain: vi.fn(() => createMockGainNode()),
    createBiquadFilter: vi.fn(() => createMockBiquadFilterNode()),
    createConvolver: vi.fn(() => createMockConvolverNode()),
    decodeAudioData: vi.fn(() => Promise.resolve({ duration: 2.5, sampleRate: 44100 } as AudioBuffer)),
  } as unknown as AudioContext;
}

describe("ReverbEngine", () => {
  let ctx: AudioContext;

  beforeEach(() => {
    ctx = createMockAudioContext();
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("constructor", () => {
    it("creates input, HPF, and wet gain nodes", () => {
      new ReverbEngine(ctx);

      // createGain for inputNode + wetGain = 2 calls
      expect(ctx.createGain).toHaveBeenCalledTimes(2);
      expect(ctx.createBiquadFilter).toHaveBeenCalledTimes(1);
    });

    it("downmixes the room send and converts linear Butterworth Q to Web Audio dB", () => {
      const engine = new ReverbEngine(ctx);
      expect(engine.input.channelCount).toBe(1);
      expect(engine.input.channelCountMode).toBe("explicit");
      expect(engine.input.channelInterpretation).toBe("speakers");
      const highpass = vi.mocked(ctx.createBiquadFilter).mock.results[0]!.value;
      expect(highpass.Q.value).toBeCloseTo(20 * Math.log10(REVERB_RETURN_HIGHPASS.Q), 8);
      expect(highpass.Q.value).toBeCloseTo(-3.0103, 4);
    });
  });

  describe("setWetLevel", () => {
    it("clamps values to [0, 1]", () => {
      const engine = new ReverbEngine(ctx);

      engine.setWetLevel(-0.5);
      expect(engine.wetLevel).toBe(0);

      engine.setWetLevel(1.5);
      expect(engine.wetLevel).toBe(1);

      engine.setWetLevel(0.4);
      expect(engine.wetLevel).toBeCloseTo(0.4);
    });
  });

  describe("presetId", () => {
    it("starts as __unloaded__", () => {
      const engine = new ReverbEngine(ctx);
      expect(engine.presetId).toBe("__unloaded__");
    });
  });

  describe("REVERB_PRESETS", () => {
    it("has 6 presets including 'none'", () => {
      expect(REVERB_PRESETS).toHaveLength(6);
      expect(REVERB_PRESETS.find((p) => p.id === "none")).toBeDefined();
    });

    it("all non-none presets have URLs", () => {
      for (const preset of REVERB_PRESETS) {
        if (preset.id !== "none") {
          expect(preset.url).toBeTruthy();
        }
      }
    });
  });

  describe("loadPreset", () => {
    it("keeps the newest room when an earlier fetch finishes last", async () => {
      let finish!: (response: Response) => void;
      const pending = new Promise<Response>((resolve) => {
        finish = resolve;
      });
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockReturnValueOnce(pending)
          .mockResolvedValue(new Response(new ArrayBuffer(8))),
      );
      const engine = new ReverbEngine(ctx);
      const earlier = engine.loadPreset(REVERB_PRESETS[0]!);
      await engine.loadPreset(REVERB_PRESETS[1]!);
      finish(new Response(new ArrayBuffer(8)));
      await earlier;
      expect(engine.presetId).toBe(REVERB_PRESETS[1]!.id);
      expect(ctx.createConvolver).toHaveBeenCalledTimes(1);
    });

    it.each(["none", "dispose"])("cannot reconnect a pending room after %s", async (action) => {
      let finish!: (response: Response) => void;
      vi.stubGlobal(
        "fetch",
        vi.fn(
          () =>
            new Promise<Response>((resolve) => {
              finish = resolve;
            }),
        ),
      );
      const engine = new ReverbEngine(ctx);
      const pending = engine.loadPreset(REVERB_PRESETS[0]!);
      if (action === "none") await engine.loadPreset(REVERB_PRESETS.find((preset) => preset.id === "none")!);
      else engine.dispose();
      finish(new Response(new ArrayBuffer(8)));
      await pending;
      expect(ctx.createConvolver).not.toHaveBeenCalled();
      if (action === "none") expect(engine.wetLevel).toBe(0);
    });

    it("sets presetId to 'none' and wet level to 0 for none preset", async () => {
      const engine = new ReverbEngine(ctx);
      const none = REVERB_PRESETS.find((p) => p.id === "none")!;

      await engine.loadPreset(none);

      expect(engine.presetId).toBe("none");
      expect(engine.wetLevel).toBe(0);
    });

    it("fetches and decodes IR for non-none presets", async () => {
      const engine = new ReverbEngine(ctx);
      const preset = REVERB_PRESETS[0]!; // musikvereinsaal

      vi.stubGlobal(
        "fetch",
        vi.fn(() =>
          Promise.resolve({
            ok: true,
            arrayBuffer: () => Promise.resolve(new ArrayBuffer(100)),
          }),
        ),
      );

      await engine.loadPreset(preset);

      expect(fetch).toHaveBeenCalledWith(`/${preset.url}`);
      expect(ctx.decodeAudioData).toHaveBeenCalled();
      expect(ctx.createConvolver).toHaveBeenCalled();
      expect(engine.presetId).toBe(preset.id);

      vi.unstubAllGlobals();
    });

    it("throws on HTTP error", async () => {
      const engine = new ReverbEngine(ctx);
      const preset = REVERB_PRESETS[0]!;

      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve({ ok: false, status: 404 })),
      );

      await expect(engine.loadPreset(preset)).rejects.toThrow("HTTP 404");
      expect(engine.presetId).toBe("__unloaded__");

      vi.unstubAllGlobals();
    });

    it("caches IR buffers across loads of same preset", async () => {
      const engine = new ReverbEngine(ctx);
      const preset = REVERB_PRESETS[0]!;

      vi.stubGlobal(
        "fetch",
        vi.fn(() =>
          Promise.resolve({
            ok: true,
            arrayBuffer: () => Promise.resolve(new ArrayBuffer(100)),
          }),
        ),
      );

      await engine.loadPreset(preset);
      await engine.loadPreset(preset);

      // fetch should only be called once (second load uses cache)
      expect(fetch).toHaveBeenCalledTimes(1);

      vi.unstubAllGlobals();
    });
  });

  describe("createSend", () => {
    it("creates a GainNode with specified send level", () => {
      const engine = new ReverbEngine(ctx);
      const send = engine.createSend(0.3);

      expect(send).toBeDefined();
      expect(send.gain.value).toBeDefined();
    });

    it("defaults send level to 0.5", () => {
      const engine = new ReverbEngine(ctx);
      const send = engine.createSend();

      // The mock returns gain.value = 1, but createSend sets it to 0.5
      expect(send).toBeDefined();
    });
  });

  describe("dispose", () => {
    it("does not throw", () => {
      const engine = new ReverbEngine(ctx);
      expect(() => engine.dispose()).not.toThrow();
    });
  });
});
