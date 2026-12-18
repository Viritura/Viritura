import { Sf2Sampler, Sf2Synth } from "@viritura/audio";

export async function createPercussionVoice(
  context: AudioContext,
  output: AudioNode,
  buffer: ArrayBuffer,
  program = 0,
) {
  const synth = await Sf2Synth.create(context, buffer);
  synth.outputNode.connect(output);
  let activeProgram = program;
  const samplerFor = (drumKitProgram: number) => new Sf2Sampler(synth, 9, 0, { isDrum: true, drumKitProgram });
  let sampler = samplerFor(activeProgram);

  return {
    play(midiNote: number, velocity = 100, durationMs = 500, kitProgram = program) {
      if (kitProgram !== activeProgram) {
        sampler = samplerFor(kitProgram);
        activeProgram = kitProgram;
      }
      const now = context.currentTime;
      sampler.noteOn(midiNote, velocity, now);
      sampler.noteOff(midiNote, now + durationMs / 1000);
    },
    dispose: () => synth.destroy(),
  };
}
