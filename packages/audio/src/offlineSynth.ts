import { SoundBankLoader, SpessaSynthProcessor, type BasicSoundBank } from "spessasynth_core";
import type { Sf2SamplerBackend } from "./Sf2Sampler";

/** A dry stereo output buffer for one MIDI channel. */
export interface OfflineDryChannelOutput {
  left: Float32Array;
  right: Float32Array;
}

function requireImmediate(options?: { time: number }): void {
  if (options) throw new Error("Offline synthesis does not support scheduled MIDI events.");
}

/** A SoundFont synthesizer driven by sample counts instead of an AudioContext. */
export class OfflineSf2Synth implements Sf2SamplerBackend {
  readonly synth: Sf2SamplerBackend["synth"];
  private nextChannel = 0;
  private dryChannelOutputs: OfflineDryChannelOutput[] = [];
  private dryChannelBuffers: Float32Array[][] = [];

  private constructor(private readonly processor: SpessaSynthProcessor) {
    this.synth = {
      midiChannels: processor.midiChannels,
      noteOn: (channel, note, velocity, options) => {
        requireImmediate(options);
        processor.noteOn(channel, note, velocity);
      },
      noteOff: (channel, note, options) => {
        requireImmediate(options);
        processor.noteOff(channel, note);
      },
      programChange: (channel, program) => processor.programChange(channel, program),
      controllerChange: (channel, cc, value, options) => {
        requireImmediate(options);
        processor.processMessage([0xb0 | (channel % 16), cc, value], channel - (channel % 16));
      },
      sendMessage: (message, offset = 0, options) => {
        requireImmediate(options);
        processor.processMessage(Array.from(message), offset);
      },
    };
  }

  /**
   * `effects` enables the synthesizer's built-in reverb and chorus. Playback
   * leaves these off and uses its own room graph. Pass a parsed bank to share
   * samples between several synthesizers.
   */
  static async create(
    soundfont: ArrayBuffer | BasicSoundBank,
    sampleRate: number,
    { effects = false }: { effects?: boolean } = {},
  ): Promise<OfflineSf2Synth> {
    const bank = soundfont instanceof ArrayBuffer ? SoundBankLoader.fromArrayBuffer(soundfont) : soundfont;
    const processor = new SpessaSynthProcessor(sampleRate, { effectsEnabled: effects, eventsEnabled: false });
    processor.soundBankManager.addSoundBank(bank, "main");
    processor.setSystemParameter("autoAllocateVoices", true);
    await processor.ready;
    return new OfflineSf2Synth(processor);
  }

  /** Parses a SoundFont once so several synthesizers can share it. */
  static parseSoundBank(soundfont: ArrayBuffer): BasicSoundBank {
    return SoundBankLoader.fromArrayBuffer(soundfont);
  }

  allocateChannels(count: number): number[] {
    const channels: number[] = [];
    while (channels.length < count) {
      const channel = this.nextChannel++;
      if (channel % 16 === 9) continue;
      while (this.processor.midiChannels.length <= channel) this.processor.createMIDIChannel();
      channels.push(channel);
    }
    return channels;
  }

  process(left: Float32Array, right: Float32Array, offset: number, count: number): void {
    this.processor.process(left, right, offset, count);
  }

  /**
   * Render the master output and isolated dry channel stems into reusable
   * buffers. The buffers contain no built-in synth effects and must not be
   * added to the master output a second time.
   */
  processWithDryChannels(left: Float32Array, right: Float32Array, offset: number, count: number): void {
    if (this.processor.midiChannels.length > 16) {
      throw new Error("Offline dry-channel output requires one synth per MIDI port (channels 0–15).");
    }
    if (this.dryChannelOutputs.length !== 16 || this.dryChannelOutputs[0]!.left.length !== left.length) {
      this.dryChannelOutputs = Array.from({ length: 16 }, () => ({
        left: new Float32Array(left.length),
        right: new Float32Array(left.length),
      }));
      this.dryChannelBuffers = this.dryChannelOutputs.map(({ left: channelLeft, right: channelRight }) => [
        channelLeft,
        channelRight,
      ]);
    }
    for (const output of this.dryChannelOutputs) {
      output.left.fill(0);
      output.right.fill(0);
    }
    this.processor.process(left, right, offset, count, this.dryChannelBuffers);
  }

  /** Read the most recent block of dry output for one MIDI channel. */
  getDryChannelOutput(channel: number): OfflineDryChannelOutput {
    if (!Number.isInteger(channel) || channel < 0 || channel > 15) {
      throw new RangeError(`Dry channel outputs support MIDI channels 0–15, received ${channel}`);
    }
    const output = this.dryChannelOutputs[channel];
    if (!output) throw new Error("Dry channel output is unavailable until processWithDryChannels is called.");
    return output;
  }

  get voiceCount(): number {
    return this.processor.voiceCount;
  }

  cancelScheduledNotes(): void {
    // Offline events are dispatched synchronously and never queued.
  }

  destroy(): void {
    this.processor.destroy();
  }
}
