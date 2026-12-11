import { resolve } from "node:path";
import { build } from "esbuild";
import { expect, test, type Page } from "@playwright/test";
import { buildReflectionWorklet } from "../../packages/audio/src/roomAcoustics";

let reflectionModule: string;

test.beforeAll(async () => {
  const result = await build({
    entryPoints: [resolve("packages", "playback", "src", "roomReflections.ts")],
    bundle: true,
    format: "esm",
    write: false,
  });
  reflectionModule = `data:text/javascript;base64,${Buffer.from(result.outputFiles[0]!.text).toString("base64")}`;
});

test.beforeEach(async ({ page }) => {
  await page.route("http://127.0.0.1/", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto("http://127.0.0.1/");
});

async function renderReflections(
  page: Page,
  parts: number,
  mode: "convolution" | "worklet",
  sampleRate = 48_000,
  seconds = 1,
) {
  return page.evaluate(
    async ({ moduleUrl, workletSource, parts, mode, sampleRate, seconds }) => {
      const { RoomReflectionBus, planRoomReflections } = (await import(
        moduleUrl
      )) as typeof import("../../packages/playback/src/roomReflections");
      const context = new OfflineAudioContext(2, sampleRate * seconds, sampleRate);
      // Playwright routing cannot intercept AudioWorklet module fetches.
      // Supply the staged source directly; registration/staging have unit tests.
      const addModule = context.audioWorklet.addModule.bind(context.audioWorklet);
      context.audioWorklet.addModule = async () => {
        const url = URL.createObjectURL(new Blob([workletSource], { type: "text/javascript" }));
        try {
          await addModule(url);
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      const signal = context.createBuffer(2, sampleRate * seconds, sampleRate);
      for (let channel = 0; channel < 2; channel++) {
        const samples = signal.getChannelData(channel);
        for (let frame = 0; frame < samples.length; frame++) {
          samples[frame] = (Math.sin((frame * (channel + 1) * 2 * Math.PI * 440) / sampleRate) * 0.1) / parts;
        }
        // Include transients to expose missing, shifted, or swapped arrivals.
        samples[channel * 500] = 0.5 / parts;
      }

      const buses: InstanceType<typeof RoomReflectionBus>[] = [];
      for (let part = 0; part < parts; part++) {
        const source = context.createBufferSource();
        source.buffer = signal;
        const position = { x: -8 + (part % 17), y: 2 + (part % 12) };
        const listener = { x: 0, y: 0 };
        if (mode === "worklet") {
          const bus = await RoomReflectionBus.create(context, position, listener);
          source.connect(bus.input);
          bus.output.connect(context.destination);
          buses.push(bus);
        } else {
          const taps = planRoomReflections(position, listener);
          const length = Math.max(...taps.map((tap) => Math.ceil(tap.delaySeconds * sampleRate) + 2));
          const impulse = context.createBuffer(1, length, sampleRate);
          const samples = impulse.getChannelData(0);
          for (const tap of taps) {
            const position = tap.delaySeconds * sampleRate;
            const first = Math.floor(position);
            samples[first]! += tap.gain * (1 - (position - first));
            samples[first + 1]! += tap.gain * (position - first);
          }
          const splitter = context.createChannelSplitter(2);
          source.connect(splitter);
          for (let bank = 0; bank < 2; bank++) {
            const merger = context.createChannelMerger(2);
            const gain = context.createGain();
            gain.gain.value = bank === 0 ? 1 : 0;
            merger.connect(gain);
            gain.connect(context.destination);
            for (let channel = 0; channel < 2; channel++) {
              const convolver = context.createConvolver();
              convolver.normalize = false;
              convolver.buffer = impulse;
              splitter.connect(convolver, channel);
              convolver.connect(merger, 0, 1 - channel);
            }
          }
        }
        source.start();
      }
      const start = performance.now();
      const rendered = await context.startRendering();
      const renderMs = performance.now() - start;
      for (const bus of buses) bus.dispose();
      return {
        renderMs,
        pcm: seconds === 1 ? [Array.from(rendered.getChannelData(0)), Array.from(rendered.getChannelData(1))] : [],
      };
    },
    { moduleUrl: reflectionModule, workletSource: buildReflectionWorklet(), parts, mode, sampleRate, seconds },
  );
}

for (const rate of [44_100, 48_000, 96_000]) {
  test(`orchestral sparse reflections preserve convolution PCM at ${rate} Hz`, async ({ page }) => {
    const reference = await renderReflections(page, 30, "convolution", rate);
    const actual = await renderReflections(page, 30, "worklet", rate);
    let residual = 0;
    let peak = 0;
    for (let channel = 0; channel < 2; channel++) {
      for (let frame = 0; frame < reference.pcm[channel]!.length; frame++) {
        const sample = reference.pcm[channel]![frame]!;
        peak = Math.max(peak, Math.abs(sample));
        residual = Math.max(residual, Math.abs(sample - actual.pcm[channel]![frame]!));
      }
    }
    expect(peak).toBeGreaterThan(0.001);
    expect(residual).toBeLessThan(1e-5);
  });
}

test("benchmarks reflection rendering at orchestral scale", async ({ page }) => {
  test.skip(process.env.VIRITURA_AUDIO_BENCHMARK !== "1", "Opt-in offline DSP benchmark");
  const results = [];
  for (const parts of [30, 60, 120]) {
    const runs = { convolution: [] as number[], worklet: [] as number[] };
    for (let repeat = 0; repeat < 3; repeat++) {
      for (const mode of ["convolution", "worklet"] as const) {
        const { renderMs } = await renderReflections(page, parts, mode, 48_000, 3);
        runs[mode].push(renderMs);
      }
    }
    const convolutionMs = runs.convolution.sort((a, b) => a - b)[1]!;
    const workletMs = runs.worklet.sort((a, b) => a - b)[1]!;
    results.push({ parts, convolutionMs, workletMs, reductionPercent: 100 * (1 - workletMs / convolutionMs) });
  }
  console.log("Reflection DSP benchmark (3 s at 48 kHz, median of 3):", JSON.stringify(results));
});
