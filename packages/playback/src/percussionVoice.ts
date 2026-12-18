import { Sf2Sampler, Sf2Synth } from "@viritura/audio";

export async function createPercussionVoice(
  context: AudioContext,
  output: AudioNode,
  buffer: ArrayBuffer,
  program = 0,
) {
  const synth = await Sf2Synth.create(context, buffer);
  synth.outputNode.connect(output);
  const sampler = new Sf2Sampler(synth, 9, 0, { isDrum: true, drumKitProgram: program });

  return {
    play(midiNote: number, velocity = 100, durationMs = 500, alternateProgram?: number) {
      const now = context.currentTime;
      sampler.noteOn(midiNote, velocity, now, alternateProgram);
      sampler.noteOff(midiNote, now + durationMs / 1000, alternateProgram);
    },
    dispose: () => synth.destroy(),
  };
}
